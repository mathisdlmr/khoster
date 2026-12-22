import { Processor } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { ArgoCdService } from '../argocd/argocd.service';
import { GitHubService } from '../github/github.service';
import type { AppType } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { LoggedWorkerHost } from '../queue';
import { mergeRelease } from '../releases/push-release';
import { transition, TransitionConflict } from '../releases/transitions';
import { appManifest, appPath } from './app-manifest';
import {
  type ApproveReleaseJob,
  type CreateTenantJob,
  type DeleteAccountJob,
  type DeleteAppJob,
  GITOPS_QUEUE,
  type SyncAppJob,
} from './gitops.queue';
import { deleteFile, putFile } from './repo-files';
import { userQuota } from '../users/quota';
import { tenantManifest, tenantPath } from './tenant-manifest';

// ponytail: concurrency 1 holds with a single worker replica; several replicas would need a lock.
@Processor(GITOPS_QUEUE, { concurrency: 1 })
export class GitopsProcessor extends LoggedWorkerHost {
  constructor(
    private readonly prisma: PrismaService,
    private readonly github: GitHubService,
    private readonly argocd: ArgoCdService,
  ) {
    super();
  }

  async process(job: Job): Promise<void> {
    if (job.name === 'create-tenant') return this.createTenant(job.data as CreateTenantJob);
    if (job.name === 'approve-release') return this.approveRelease(job.data as ApproveReleaseJob);
    if (job.name === 'delete-app') return this.deleteApp(job.data as DeleteAppJob);
    if (job.name === 'sync-app') return this.syncApp(job.data as SyncAppJob);
    if (job.name === 'delete-account') return this.deleteAccount(job.data as DeleteAccountJob);
    throw new Error(`Unknown job ${job.name}`);
  }

  protected describe(job: Job) {
    const data = job.data as Partial<CreateTenantJob & ApproveReleaseJob & DeleteAppJob>;
    return { userId: data.userId, releaseId: data.releaseId, appId: data.appId };
  }

  /** delete-app: the App CR of a deleted app leaves khoster-gitops. Replayable. */
  private async deleteApp({ appId }: DeleteAppJob): Promise<void> {
    const app = await this.prisma.app.findUnique({
      where: { id: appId },
      include: { owner: { select: { slug: true } } },
    });
    if (!app?.deletedAt) {
      return void this.logger.warn({ appId }, 'delete-app: app not deleted, nothing to do');
    }
    // A new app with the same slug owns the same CR path: a late retry must not delete its site.
    const successor = await this.prisma.app.findFirst({
      where: { ownerId: app.ownerId, slug: app.slug, deletedAt: null },
    });
    if (successor) {
      return void this.logger.warn(
        { appId, successorId: successor.id },
        'delete-app: the slug belongs to a new app, CR kept',
      );
    }
    const tenant = app.owner.slug;
    const result = await deleteFile(
      this.github.octokit,
      this.github.gitops,
      appPath(tenant, app.slug),
      `feat(apps): delete ${tenant}/${app.slug}`,
    );
    if (result === 'deleted') await this.argocd.refreshTenant(tenant);
    this.logger.log({ appId, appCr: result }, `App ${tenant}/${app.slug}: CR ${result}`);
  }

  /**
   * delete-account: the files of the tenant leave khoster-gitops (the ApplicationSet then deletes
   * its Application, whose finalizer takes the CRs and the namespace), then the account goes:
   * audit lines kept without IP nor email, everything else by cascade. Replayable.
   */
  private async deleteAccount({ userId }: DeleteAccountJob): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { apps: { select: { slug: true } } },
    });
    if (!user) return void this.logger.log({ userId }, 'delete-account: already deleted');
    if (user.status !== 'DISABLED') {
      return void this.logger.warn({ userId }, 'delete-account: account active again, kept');
    }
    // Every App CR this account ever had: soft-deleted apps included, their file may remain.
    const paths = [
      ...new Set(user.apps.map((app) => appPath(user.slug, app.slug))),
      tenantPath(user.slug),
    ];
    for (const path of paths) {
      await deleteFile(
        this.github.octokit,
        this.github.gitops,
        path,
        `feat(tenants): delete ${user.slug}`,
      );
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.auditLog.updateMany({ where: { actorId: userId }, data: { ip: null } });
      await tx.$executeRaw`
        UPDATE audit_logs SET metadata = metadata - 'email'
        WHERE lower(metadata->>'email') = lower(${user.email}::text)`;
      await tx.invitation.deleteMany({ where: { email: user.email } });
      await tx.user.delete({ where: { id: userId } });
    });
    this.logger.log({ userId }, `Account ${userId} deleted, tenant ${user.slug} removed`);
  }

  /**
   * APPROVED → DEPLOYING: squash merge and tag in khoster-builds, App CR in khoster-gitops.
   * Every step can be replayed (spec 03, "Idempotence"). reconcile-releases then follows the
   * rollout to LIVE or DEPLOY_FAILED.
   */
  /**
   * sync-app: the runtime variables changed. Rewrites the CR of the release in place (deploying
   * or live) with the variables as they are now; the operator rolls the Deployment. Replayable:
   * an identical file is not committed.
   */
  private async syncApp({ appId }: SyncAppJob): Promise<void> {
    const app = await this.prisma.app.findUnique({
      where: { id: appId },
      include: {
        owner: { select: { slug: true } },
        envVars: { where: { scope: 'RUNTIME' } },
        releases: {
          where: { status: { in: ['DEPLOYING', 'LIVE'] } },
          orderBy: { number: 'desc' },
          take: 1,
        },
      },
    });
    const release = app?.releases[0];
    if (!app || app.deletedAt || !release?.imageRef || !release.imageDigest) {
      this.logger.log({ appId }, 'sync-app: no deployed release, the next one takes the variables');
      return;
    }
    const tenant = app.owner.slug;
    const result = await this.writeAppCr(
      tenant,
      app,
      { imageRef: release.imageRef, imageDigest: release.imageDigest, number: release.number },
      `feat(apps): update the variables of ${tenant}/${app.slug}`,
    );
    this.logger.log({ appId, appCr: result }, `App ${tenant}/${app.slug}: variables synced`);
  }

  /** The App CR of a release, with the app's variables as they are now, then an ArgoCD refresh. */
  private async writeAppCr(
    tenant: string,
    app: {
      slug: string;
      type: AppType;
      hostname: string;
      envVars: { key: string; value: string | null; isSecret: boolean }[];
    },
    release: { imageRef: string; imageDigest: string; number: number },
    message: string,
  ) {
    const nextjs = app.type === 'NEXTJS';
    const result = await putFile(
      this.github.octokit,
      this.github.gitops,
      appPath(tenant, app.slug),
      appManifest({
        tenant,
        app: app.slug,
        type: app.type,
        imageRef: release.imageRef,
        imageDigest: release.imageDigest,
        release: release.number,
        hostname: app.hostname,
        // A secret never goes in env: an empty env entry would shadow its envFrom value.
        env: nextjs
          ? Object.fromEntries(
              app.envVars.filter((v) => !v.isSecret).map((v) => [v.key, v.value ?? '']),
            )
          : {},
        secretsRef: nextjs && app.envVars.some((v) => v.isSecret),
      }),
      message,
    );
    await this.argocd.refreshTenant(tenant);
    return result;
  }

  private async approveRelease({ releaseId }: ApproveReleaseJob): Promise<void> {
    const release = await this.prisma.release.findUnique({
      where: { id: releaseId },
      include: {
        app: {
          include: {
            owner: { select: { slug: true } },
            envVars: { where: { scope: 'RUNTIME' } },
          },
        },
      },
    });
    if (release?.status !== 'APPROVED') {
      this.logger.warn(
        { releaseId, status: release?.status },
        'approve-release: release not approved, nothing to do',
      );
      return;
    }
    const { prNumber, headSha, imageRef, imageDigest } = release;
    if (!imageRef || !imageDigest)
      throw new Error(`Release ${releaseId} is approved without an image`);
    const tenant = release.app.owner.slug;
    const app = release.app.slug;
    const rollback = release.rollbackOf !== null;
    // A rollback deploys an image already merged and tagged: it keeps the tag of its source.
    let tag = release.gitTag;
    let mergeSha: string | undefined;
    if (!rollback) {
      if (!prNumber || !headSha) throw new Error(`Release ${releaseId} is approved without a PR`);
      tag = `${tenant}-${app}-r${release.number}`;
      mergeSha = await mergeRelease(this.github.octokit, this.github.builds, {
        prNumber,
        headSha,
        branch: release.branch,
        tag,
        title: `${tenant}/${app}: release ${release.number}`,
      });
    }
    const result = await this.writeAppCr(
      tenant,
      release.app,
      { imageRef, imageDigest, number: release.number },
      rollback
        ? `feat(apps): roll ${tenant}/${app} back with release ${release.number}`
        : `feat(apps): deploy ${tenant}/${app} release ${release.number}`,
    );
    try {
      await this.prisma.$transaction((tx) =>
        transition(tx, releaseId, 'APPROVED', 'DEPLOYING', {
          message: rollback ? 'Déploiement en cours.' : 'Validée, déploiement en cours.',
          data: { gitTag: tag },
        }),
      );
    } catch (err) {
      if (!(err instanceof TransitionConflict)) throw err;
      this.logger.warn({ releaseId }, 'approve-release: release moved meanwhile');
      return;
    }
    this.logger.log(
      { releaseId, prNumber, mergeSha, tag, appCr: result },
      `Release ${releaseId}: merged, tagged ${tag}, App CR ${result}`,
    );
  }

  /** The Tenant CR, from which the operator creates tenant-<slug> (ArgoCD ApplicationSet). */
  private async createTenant({ userId }: CreateTenantJob): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      this.logger.warn({ userId }, 'create-tenant: user no longer exists, nothing to do');
      return;
    }
    const result = await putFile(
      this.github.octokit,
      this.github.gitops,
      tenantPath(user.slug),
      tenantManifest(user.slug, user.displayName, userQuota(user)),
      `chore(tenants): write tenant ${user.slug}`,
    );
    this.logger.log({ userId, result }, `Tenant ${user.slug}: ${result}`);
  }
}

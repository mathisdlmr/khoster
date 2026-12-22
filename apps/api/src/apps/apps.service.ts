import {
  type App,
  appHostname,
  CANCELLABLE_RELEASE_STATUSES,
  type CreateAppRequest,
  type UpdateAppRequest,
} from '@khoster/contracts';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/decorators';
import { ClusterService } from '../cluster/cluster.service';
import type { EnvScope, Prisma } from '../generated/prisma/client';
import { GitopsService } from '../gitops/gitops.service';
import { InfisicalService } from '../infisical/infisical.service';
import { PrismaService } from '../prisma/prisma.service';
import { RELEASES_QUEUE, releaseJobOptions } from '../releases/releases.queue';
import { transition } from '../releases/transitions';

export const appInclude = {
  owner: { select: { id: true, slug: true } },
  envVars: { orderBy: { key: 'asc' as const } },
  releases: {
    orderBy: { number: 'desc' as const },
    take: 1,
    select: { id: true, number: true, status: true, updatedAt: true },
  },
} satisfies Prisma.AppInclude;
type AppRow = Prisma.AppGetPayload<{ include: typeof appInclude }>;

export function toApp(app: AppRow): App {
  return {
    id: app.id,
    slug: app.slug,
    name: app.name,
    type: app.type,
    hostname: app.hostname,
    url: `https://${app.hostname}`,
    outputDir: app.outputDir,
    buildEnv: envOf(app.envVars, 'BUILD'),
    runtimeEnv: envOf(app.envVars, 'RUNTIME'),
    secretKeys: app.envVars.filter((v) => v.isSecret).map((v) => v.key),
    owner: app.owner,
    currentReleaseId: app.currentReleaseId,
    latestRelease: app.releases[0]
      ? { ...app.releases[0], updatedAt: app.releases[0].updatedAt.toISOString() }
      : null,
    createdAt: app.createdAt.toISOString(),
    updatedAt: app.updatedAt.toISOString(),
  };
}

const notFound = () => new NotFoundException({ code: 'APP_NOT_FOUND', message: 'App not found' });
const envRows = (env: Record<string, string>, scope: EnvScope) =>
  Object.entries(env).map(([key, value]) => ({ key, value, scope }));
/** Plain variables of a scope: secrets have no value here, they are listed apart (secretKeys). */
const envOf = (
  rows: { key: string; value: string | null; scope: EnvScope; isSecret: boolean }[],
  scope: EnvScope,
) =>
  Object.fromEntries(
    rows.filter((v) => v.scope === scope && !v.isSecret).map((v) => [v.key, v.value ?? '']),
  );
const nextjsOnly = () =>
  new BadRequestException({
    code: 'RUNTIME_ENV_NEXTJS_ONLY',
    message: 'Runtime variables and secrets only apply to Next.js apps',
  });
const keyTaken = (key: string) =>
  new ConflictException({
    code: 'ENV_KEY_TAKEN',
    message: `${key} is already a secret or a runtime variable of this app`,
  });

@Injectable()
export class AppsService {
  private readonly logger = new Logger(AppsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly cluster: ClusterService,
    private readonly gitops: GitopsService,
    private readonly infisical: InfisicalService,
    @InjectQueue(RELEASES_QUEUE) private readonly releases: Queue,
  ) {}

  list(user: AuthUser): Promise<App[]> {
    return this.listByOwner(user.id);
  }

  /** The apps of one account (its own list, or the admin's view of a user). */
  async listByOwner(ownerId: string): Promise<App[]> {
    const apps = await this.prisma.app.findMany({
      where: { ownerId, deletedAt: null },
      include: appInclude,
      orderBy: { createdAt: 'asc' },
    });
    return apps.map(toApp);
  }

  /** The app, if the user owns it or is admin. Another user's app is a 404: its existence is not revealed. */
  async findOwned(id: string, user: AuthUser): Promise<AppRow> {
    const app = await this.prisma.app.findFirst({
      where: { id, deletedAt: null },
      include: appInclude,
    });
    if (!app || (app.ownerId !== user.id && user.role !== 'ADMIN')) throw notFound();
    return app;
  }

  async create(input: CreateAppRequest, user: AuthUser, ip?: string): Promise<App> {
    const hostname = appHostname(input.slug, user.slug);
    await this.assertHostnameFree(hostname);

    const app = await this.prisma
      .$transaction(async (tx) => {
        // Serialises the creations of one user, so two parallel requests cannot pass the limit.
        const [{ max }] = await tx.$queryRaw<{ max: number }[]>`
          SELECT quota_max_apps AS max FROM users WHERE id = ${user.id}::uuid FOR UPDATE`;
        const count = await tx.app.count({ where: { ownerId: user.id, deletedAt: null } });
        if (count >= max) {
          throw new ConflictException({
            code: 'APP_LIMIT_REACHED',
            message: `${max} apps per user at most`,
          });
        }
        return tx.app.create({
          data: {
            ownerId: user.id,
            slug: input.slug,
            name: input.name,
            type: input.type,
            hostname,
            outputDir: input.outputDir ?? null,
            envVars: {
              create: [
                ...envRows(input.buildEnv, 'BUILD'),
                ...envRows(input.runtimeEnv, 'RUNTIME'),
              ],
            },
          },
          include: appInclude,
        });
      })
      .catch((error: unknown) => {
        // Unique violation: slug already used by one of the user's live apps (same hostname).
        if ((error as { code?: string }).code !== 'P2002') throw error;
        throw new ConflictException({
          code: 'APP_SLUG_TAKEN',
          message: 'You already have an app with this name',
        });
      });

    await this.audit.log({
      actorId: user.id,
      action: 'app.created',
      targetType: 'app',
      targetId: app.id,
      metadata: { slug: app.slug, type: app.type },
      ip,
    });
    return toApp(app);
  }

  async update(id: string, input: UpdateAppRequest, user: AuthUser, ip?: string): Promise<App> {
    const app = await this.findOwned(id, user);
    if (input.outputDir != null && app.type !== 'REACT') {
      throw new BadRequestException({
        code: 'OUTPUT_DIR_REACT_ONLY',
        message: 'outputDir only applies to React apps',
      });
    }
    if (input.runtimeEnv && Object.keys(input.runtimeEnv).length > 0 && app.type !== 'NEXTJS') {
      throw nextjsOnly();
    }
    const secret = Object.keys(input.runtimeEnv ?? {}).find((key) =>
      app.envVars.some((v) => v.isSecret && v.key === key),
    );
    if (secret) throw keyTaken(secret);
    const updated = await this.prisma.$transaction(async (tx) => {
      for (const [scope, env] of [
        ['BUILD', input.buildEnv],
        ['RUNTIME', input.runtimeEnv],
      ] as const) {
        if (!env) continue;
        // Secrets are set one by one (putSecret), never replaced with the plain variables.
        await tx.envVar.deleteMany({ where: { appId: id, scope, isSecret: false } });
        await tx.envVar.createMany({
          data: envRows(env, scope).map((row) => ({ ...row, appId: id })),
        });
      }
      return tx.app.update({
        where: { id },
        data: { name: input.name, outputDir: input.outputDir },
        include: appInclude,
      });
    });
    if (input.runtimeEnv) await this.gitops.syncApp(id);
    await this.audit.log({
      actorId: user.id,
      action: 'app.updated',
      targetType: 'app',
      targetId: id,
      // Keys only: build values are not secret, but they are the user's data.
      metadata: {
        fields: Object.keys(input),
        buildEnvKeys: Object.keys(input.buildEnv ?? {}),
        runtimeEnvKeys: Object.keys(input.runtimeEnv ?? {}),
      },
      ip,
    });
    return toApp(updated);
  }

  /**
   * Soft delete: frees the slug and hostname. ponytail: the site itself (App CR, image) is not
   * removed yet, that comes with deployments in M5.
   */
  /** Creates or replaces a runtime variable; the running site gets it at once (sync-app). */
  async putVariable(
    id: string,
    key: string,
    value: string,
    user: AuthUser,
    ip?: string,
  ): Promise<App> {
    const app = await this.findOwned(id, user);
    if (app.type !== 'NEXTJS') throw nextjsOnly();
    if (app.envVars.some((v) => v.isSecret && v.key === key)) throw keyTaken(key);
    const count = app.envVars.filter((v) => v.scope === 'RUNTIME' && !v.isSecret).length;
    if (count >= 50 && !app.envVars.some((v) => v.scope === 'RUNTIME' && v.key === key)) {
      throw new BadRequestException({
        code: 'TOO_MANY_VARIABLES',
        message: '50 variables au plus',
      });
    }
    await this.prisma.envVar.upsert({
      where: { appId_scope_key: { appId: id, scope: 'RUNTIME', key } },
      create: { appId: id, scope: 'RUNTIME', key, value },
      update: { value },
    });
    await this.gitops.syncApp(id);
    await this.audit.log({
      actorId: user.id,
      action: 'app.variable_set',
      targetType: 'app',
      targetId: id,
      metadata: { key },
      ip,
    });
    return toApp(await this.findOwned(id, user));
  }

  async deleteVariable(id: string, key: string, user: AuthUser, ip?: string): Promise<App> {
    const app = await this.findOwned(id, user);
    if (!app.envVars.some((v) => v.scope === 'RUNTIME' && !v.isSecret && v.key === key)) {
      throw new NotFoundException({ code: 'VARIABLE_NOT_FOUND', message: 'Variable not found' });
    }
    await this.prisma.envVar.delete({
      where: { appId_scope_key: { appId: id, scope: 'RUNTIME', key } },
    });
    await this.gitops.syncApp(id);
    await this.audit.log({
      actorId: user.id,
      action: 'app.variable_deleted',
      targetType: 'app',
      targetId: id,
      metadata: { key },
      ip,
    });
    return toApp(await this.findOwned(id, user));
  }

  /** Creates or replaces a secret variable: the value goes to Infisical, only the name stays here. */
  async putSecret(
    id: string,
    key: string,
    value: string,
    user: AuthUser,
    ip?: string,
  ): Promise<App> {
    const app = await this.findOwned(id, user);
    if (app.type !== 'NEXTJS') throw nextjsOnly();
    if (app.envVars.some((v) => v.scope === 'RUNTIME' && !v.isSecret && v.key === key)) {
      throw keyTaken(key);
    }
    await this.secrets('set', app.id, key, () =>
      this.infisical.putSecret(app.owner.slug, app.slug, key, value),
    );
    await this.prisma.envVar.upsert({
      where: { appId_scope_key: { appId: id, scope: 'RUNTIME', key } },
      create: { appId: id, scope: 'RUNTIME', key, isSecret: true, value: null },
      update: {}, // updatedAt moves anyway: the value changed in Infisical
    });
    await this.gitops.syncApp(id); // the first secret turns secretsRef on
    await this.audit.log({
      actorId: user.id,
      action: 'app.secret_set',
      targetType: 'app',
      targetId: id,
      metadata: { key },
      ip,
    });
    return toApp(await this.findOwned(id, user));
  }

  async deleteSecret(id: string, key: string, user: AuthUser, ip?: string): Promise<App> {
    const app = await this.findOwned(id, user);
    if (!app.envVars.some((v) => v.isSecret && v.key === key)) {
      throw new NotFoundException({ code: 'SECRET_NOT_FOUND', message: 'Secret not found' });
    }
    await this.secrets('delete', app.id, key, () =>
      this.infisical.deleteSecret(app.owner.slug, app.slug, key),
    );
    await this.prisma.envVar.delete({
      where: { appId_scope_key: { appId: id, scope: 'RUNTIME', key } },
    });
    await this.gitops.syncApp(id); // the last secret turns secretsRef off
    await this.audit.log({
      actorId: user.id,
      action: 'app.secret_deleted',
      targetType: 'app',
      targetId: id,
      metadata: { key },
      ip,
    });
    return toApp(await this.findOwned(id, user));
  }

  /** An Infisical call on behalf of the user: 503 when off or failing (the body is masked like any 5xx), logged without the value. */
  private async secrets(
    operation: string,
    appId: string,
    key: string,
    call: () => Promise<void>,
  ): Promise<void> {
    if (!this.infisical.enabled) {
      this.logger.warn({ appId, key }, `Cannot ${operation} secret ${key}: Infisical is off`);
      throw new ServiceUnavailableException();
    }
    try {
      await call();
    } catch (err) {
      this.logger.error(
        { err, appId, key },
        `Could not ${operation} secret ${key} of app ${appId}`,
      );
      throw new ServiceUnavailableException();
    }
  }

  /**
   * Soft delete, then the gitops queue removes the App CR (ArgoCD prunes it). A release waiting
   * is cancelled; one being deployed must finish first, or approve-release would write the CR back.
   */
  async remove(id: string, user: AuthUser, ip?: string): Promise<void> {
    const app = await this.findOwned(id, user);
    const cancelled = await this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<unknown[]>`
        SELECT id FROM apps WHERE id = ${id}::uuid AND deleted_at IS NULL FOR UPDATE`;
      if (locked.length === 0) throw notFound();
      const open = await tx.release.findFirst({
        where: {
          appId: id,
          status: { in: [...CANCELLABLE_RELEASE_STATUSES, 'APPROVED', 'DEPLOYING'] },
        },
      });
      if (open && !CANCELLABLE_RELEASE_STATUSES.includes(open.status)) {
        throw new ConflictException({
          code: 'RELEASE_IN_PROGRESS',
          message: 'Une release est en cours de déploiement : attends la fin pour supprimer l’app.',
        });
      }
      if (open) {
        await transition(tx, open.id, open.status, 'CANCELLED', { message: 'App supprimée.' });
      }
      await tx.app.update({ where: { id }, data: { deletedAt: new Date() } });
      return open;
    });
    await this.audit.log({
      actorId: user.id,
      action: 'app.deleted',
      targetType: 'app',
      targetId: id,
      ip,
    });
    if (app.envVars.some((v) => v.isSecret)) {
      // The API holds the Infisical identity, not the worker: the folder goes here.
      await this.infisical.deleteApp(app.owner.slug, app.slug).catch((err: unknown) => {
        this.logger.error({ err, appId: id }, `Could not delete the secrets of deleted app ${id}`);
      });
    }
    try {
      if (cancelled) {
        await this.releases.add(
          'close-release',
          { releaseId: cancelled.id },
          { ...releaseJobOptions, jobId: `close-release-${cancelled.id}` },
        );
      }
      await this.gitops.deleteApp(id);
    } catch (err) {
      // ponytail: the CR stays until a manual requeue (gitops.deleteApp), Redis being down is rare.
      this.logger.error({ err, appId: id }, `Could not queue the clean-up of deleted app ${id}`);
    }
  }

  /** A hostname served by another Ingress of the homelab would capture (or lose) its traffic. */
  private async assertHostnameFree(hostname: string) {
    const hosts = await this.cluster.ingressHosts().catch((err: unknown) => {
      this.logger.error({ err, hostname }, 'Cannot read cluster Ingresses to check a hostname');
      throw new ServiceUnavailableException();
    });
    if (hosts.has(hostname)) {
      this.logger.warn(`Hostname ${hostname} refused: already served by a cluster Ingress`);
      throw new ConflictException({
        code: 'HOSTNAME_TAKEN',
        message: 'This address is already used on the cluster',
      });
    }
  }
}

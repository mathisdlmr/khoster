import type { RemovedFile } from '@khoster/contracts';
import { Processor } from '@nestjs/bullmq';
import { Inject } from '@nestjs/common';
import type { Job } from 'bullmq';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CONFIG, type Config } from '../config';
import { GitHubService } from '../github/github.service';
import { PrismaService } from '../prisma/prisma.service';
import { LoggedWorkerHost } from '../queue';
import { StorageService } from '../storage/storage.service';
import { checkProject } from './project-check';
import { binaryFileCount, closeRelease, MAX_BINARY_FILES, pushRelease } from './push-release';
import { ReleaseNotifier } from '../notifications/release-notifier';
import { ReleaseReconciler } from './reconcile';
import { RELEASES_QUEUE, type RecordBuildJob, type ReleaseJob } from './releases.queue';
import { transition, TransitionConflict } from './transitions';
import { extractZip, InvalidUpload, readZipEntry } from './unzip';
import { Redis } from 'ioredis';
import { REDIS } from '../redis';

const CANCELLED_COMMENT = 'Release annulée dans Khoster.';
const PLATFORM_ERROR =
  'La validation a échoué à cause d’une erreur de la plateforme. Réessaie dans quelques minutes.';

function removedMessage(removed: RemovedFile[]): string | undefined {
  if (removed.length === 0) return undefined;
  const list = removed
    .map((r) => (r.files > 1 ? `${r.path} (${r.files} fichiers)` : r.path))
    .join(', ');
  const env = removed.some((r) => r.path.split('/').at(-1)!.startsWith('.env'))
    ? ' Les fichiers .env ne sont jamais publiés : déclare ces valeurs dans les variables de l’app.'
    : '';
  return `Fichiers retirés : ${list}.${env}`;
}

@Processor(RELEASES_QUEUE, { concurrency: 2 })
export class ReleasesProcessor extends LoggedWorkerHost {
  constructor(
    private readonly prisma: PrismaService,
    private readonly github: GitHubService,
    private readonly storage: StorageService,
    @Inject(CONFIG) private readonly config: Config,
    private readonly reconciler: ReleaseReconciler,
    private readonly notifier: ReleaseNotifier,
    @Inject(REDIS) private readonly redis: Redis,
  ) {
    super();
  }

  /**
   * GitHub allows about 500 content creations an hour for the whole platform: one user's binaries
   * (one createBlob each) stay under MAX_BINARY_FILES an hour, whatever the number of uploads.
   * ponytail: a retried push counts its blobs again; reuse the blobs already in the repo if that bites.
   */
  private async spendBlobBudget(userId: string, blobs: number): Promise<void> {
    if (blobs === 0) return;
    const key = `ratelimit:blobs:user:${userId}`;
    const [[, spent]] = (await this.redis
      .multi()
      .incrby(key, blobs)
      .expire(key, 3600, 'NX')
      .exec()) as [[Error | null, number]];
    if (spent > MAX_BINARY_FILES) {
      await this.redis.decrby(key, blobs); // a refused release spends nothing
      throw new InvalidUpload(
        `Trop de fichiers binaires envoyés cette heure-ci (${MAX_BINARY_FILES} au plus) : réessaie dans une heure.`,
      );
    }
  }

  async process(job: Job): Promise<void> {
    if (job.name === 'reconcile-releases') return this.reconciler.reconcile();
    const { releaseId } = job.data as ReleaseJob;
    if (job.name === 'close-release') return this.cleanUpClosed(releaseId);
    if (job.name === 'record-build') {
      try {
        return await this.recordBuild(job.data as RecordBuildJob);
      } catch (err) {
        if (job.attemptsMade + 1 >= (job.opts.attempts ?? 1)) await this.buildUnreadable(releaseId);
        throw err;
      }
    }
    if (job.name !== 'process-upload') throw new Error(`Unknown job ${job.name}`);
    try {
      await this.processUpload(releaseId);
    } catch (err) {
      // Last attempt: the release must not stay VALIDATING forever.
      if (job.attemptsMade + 1 >= (job.opts.attempts ?? 1))
        await this.reject(releaseId, PLATFORM_ERROR);
      throw err;
    }
  }

  protected describe(job: Job) {
    return { releaseId: (job.data as Partial<ReleaseJob>).releaseId };
  }

  /** Validates the zip, pushes it to a release branch and opens the PR. Can be replayed. */
  private async processUpload(releaseId: string): Promise<void> {
    const release = await this.prisma.release.findUnique({
      where: { id: releaseId },
      include: {
        creator: { select: { slug: true } },
        app: { include: { owner: true, envVars: { where: { scope: 'BUILD' } } } },
      },
    });
    if (!release) return void this.logger.warn({ releaseId }, 'process-upload: release gone');
    if (release.status === 'UPLOADED') {
      await this.prisma.$transaction((tx) => transition(tx, releaseId, 'UPLOADED', 'VALIDATING'));
    } else if (release.status !== 'VALIDATING') {
      return void this.logger.log(
        { releaseId, status: release.status },
        'process-upload: nothing to do',
      );
    }
    if (!release.archiveKey) throw new Error(`Release ${releaseId} has no archive`);

    const { app } = release;
    const dir = await mkdtemp(join(this.config.WORK_DIR || tmpdir(), `release-${releaseId}-`));
    try {
      const zip = join(dir, 'upload.zip');
      const src = join(dir, 'src');
      await this.storage.download(release.archiveKey, zip);
      let extracted;
      try {
        extracted = await extractZip(zip, src, app.type);
        await checkProject(src, extracted.files, app.type);
        const binaries = await binaryFileCount(src, extracted.files);
        if (binaries > MAX_BINARY_FILES) {
          throw new InvalidUpload(
            `Le site contient plus de ${MAX_BINARY_FILES} fichiers binaires (images, polices...) : réduis-en le nombre ou regroupe-les.`,
          );
        }
        await this.spendBlobBudget(app.owner.id, binaries);
      } catch (err) {
        if (!(err instanceof InvalidUpload)) throw err;
        this.logger.log({ releaseId, reason: err.message }, `Release ${releaseId} is invalid`);
        return await this.reject(releaseId, err.message);
      }

      const tenant = app.owner.slug;
      const pushed = await pushRelease(this.github.octokit, this.github.builds, {
        tenant,
        app: app.slug,
        number: release.number,
        dir: src,
        files: extracted.files,
        khosterJson: {
          tenant,
          app: app.slug,
          type: app.type.toLowerCase(),
          release: release.number,
          ...(app.type === 'REACT' && {
            outputDir: app.outputDir ?? (await this.defaultOutputDir(src)),
          }),
          buildEnv: Object.fromEntries(app.envVars.map((v) => [v.key, v.value ?? ''])),
        },
        prTitle: `${tenant}/${app.slug} : release ${release.number}`,
        prBody: [
          `Release ${release.number} de \`${tenant}/${app.slug}\` (${app.type.toLowerCase()}), déposée par \`${release.creator.slug}\`.`,
          '',
          `Fichiers retirés : ${extracted.removed.map((r) => `\`${r.path}\``).join(', ') || 'aucun'}.`,
          '',
          `[Voir l’app dans Khoster](${this.config.WEB_URL}/apps/${app.id})`,
        ].join('\n'),
      });

      try {
        await this.prisma.$transaction((tx) =>
          transition(tx, releaseId, 'VALIDATING', 'BUILDING', {
            message: [removedMessage(extracted.removed), 'PR ouverte, build en cours.']
              .filter(Boolean)
              .join(' '),
            metadata: { removed: extracted.removed, prNumber: pushed.prNumber },
            data: {
              branch: pushed.branch,
              prNumber: pushed.prNumber,
              headSha: pushed.headSha,
              removedFiles: extracted.removed,
              archiveKey: null,
            },
          }),
        );
      } catch (err) {
        if (!(err instanceof TransitionConflict)) throw err;
        // Cancelled while pushing: close-release may have run before the PR existed.
        this.logger.log(
          { releaseId },
          `Release ${releaseId} cancelled during the push, closing its PR`,
        );
        await closeRelease(
          this.github.octokit,
          this.github.builds,
          pushed.prNumber,
          pushed.branch,
          CANCELLED_COMMENT,
        );
        await this.prisma.release.update({
          where: { id: releaseId },
          data: { branch: pushed.branch, prNumber: pushed.prNumber },
        });
      }
      await this.deleteArchive(releaseId, release.archiveKey);
      this.logger.log(
        { releaseId, prNumber: pushed.prNumber },
        `Release ${releaseId}: PR #${pushed.prNumber}`,
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  /** VALIDATING → INVALID with the reason shown to the user, and the zip deleted. */
  private async reject(releaseId: string, reason: string): Promise<void> {
    try {
      await this.prisma.$transaction((tx) =>
        transition(tx, releaseId, 'VALIDATING', 'INVALID', {
          message: reason,
          data: { failureReason: reason, archiveKey: null },
        }),
      );
    } catch (err) {
      if (!(err instanceof TransitionConflict)) throw err;
      this.logger.log(
        { releaseId },
        `Release ${releaseId} no longer validating, not marked invalid`,
      );
      return;
    }
    await this.deleteArchive(releaseId, `${releaseId}.zip`);
  }

  /** record-build: the digest of the image the run pushed, then AWAITING_APPROVAL. */
  private async recordBuild({ releaseId, runId, runUrl }: RecordBuildJob): Promise<void> {
    const release = await this.prisma.release.findUnique({
      where: { id: releaseId },
      include: { app: { include: { owner: true } } },
    });
    if (release?.status !== 'BUILDING') {
      return void this.logger.log(
        { releaseId, status: release?.status },
        'record-build: not building, skipped',
      );
    }
    const { octokit, builds } = this.github;
    const { data } = await octokit.rest.actions.listWorkflowRunArtifacts({
      ...builds,
      run_id: runId,
      name: 'digest',
    });
    const artifact = data.artifacts.find((a) => a.name === 'digest' && !a.expired);
    if (!artifact) throw new Error(`Run ${runId} has no digest artifact`);
    const zip = await octokit.rest.actions.downloadArtifact({
      ...builds,
      artifact_id: artifact.id,
      archive_format: 'zip',
    });
    const digest = (await readZipEntry(Buffer.from(zip.data as ArrayBuffer), 'digest.txt'))
      .toString('utf8')
      .trim();
    if (!/^sha256:[a-f0-9]{64}$/.test(digest))
      throw new Error(`Run ${runId}: invalid digest artifact`);

    const imageRef = `ghcr.io/${builds.owner.toLowerCase()}/khoster-apps/${release.app.owner.slug}-${release.app.slug}`;
    try {
      await this.prisma.$transaction((tx) =>
        transition(tx, releaseId, 'BUILDING', 'AWAITING_APPROVAL', {
          message: 'Image construite, en attente de validation.',
          metadata: { runId, digest },
          data: { imageRef, imageDigest: digest, buildRunUrl: runUrl },
        }),
      );
    } catch (err) {
      if (!(err instanceof TransitionConflict)) throw err;
      return void this.logger.log({ releaseId }, 'record-build: release moved meanwhile');
    }
    this.logger.log({ releaseId, runId, digest }, `Release ${releaseId} awaits approval`);
    await this.notifier.notify(releaseId, 'awaitingApproval');
  }

  /** Last record-build attempt failed: the image exists but Khoster cannot pin it. */
  private async buildUnreadable(releaseId: string): Promise<void> {
    const reason = 'Le build a réussi mais son résultat est illisible. Dépose à nouveau ton zip.';
    try {
      await this.prisma.$transaction((tx) =>
        transition(tx, releaseId, 'BUILDING', 'BUILD_FAILED', {
          message: reason,
          data: { failureReason: reason },
        }),
      );
    } catch (err) {
      if (!(err instanceof TransitionConflict)) throw err;
      return;
    }
    await this.notifier.notify(releaseId, 'buildFailed');
  }

  /** close-release: the zip and the PR of a cancelled or rejected release. Idempotent. */
  private async cleanUpClosed(releaseId: string): Promise<void> {
    const release = await this.prisma.release.findUnique({ where: { id: releaseId } });
    if (release?.status !== 'CANCELLED' && release?.status !== 'REJECTED') {
      return void this.logger.warn(
        { releaseId, status: release?.status },
        'close-release: neither cancelled nor rejected, skipped',
      );
    }
    if (release.archiveKey) {
      await this.storage.delete(release.archiveKey);
      await this.prisma.release.update({ where: { id: releaseId }, data: { archiveKey: null } });
    }
    if (release.prNumber) {
      await closeRelease(
        this.github.octokit,
        this.github.builds,
        release.prNumber,
        release.branch,
        release.status === 'REJECTED'
          ? `Release refusée : ${release.reviewComment ?? ''}`
          : CANCELLED_COMMENT,
      );
      this.logger.log({ releaseId, prNumber: release.prNumber }, `Closed PR #${release.prNumber}`);
    }
  }

  private async defaultOutputDir(src: string): Promise<string> {
    const pkg = JSON.parse(await readFile(join(src, 'package.json'), 'utf8')) as {
      dependencies?: object;
      devDependencies?: object;
    };
    return 'react-scripts' in { ...pkg.dependencies, ...pkg.devDependencies } ? 'build' : 'dist';
  }

  /** A zip left behind costs disk space only: logged, never fails the job. */
  private async deleteArchive(releaseId: string, key: string): Promise<void> {
    await this.storage.delete(key).catch((err: unknown) => {
      this.logger.warn({ err, releaseId, key }, `Could not delete upload ${key} from Garage`);
    });
  }
}

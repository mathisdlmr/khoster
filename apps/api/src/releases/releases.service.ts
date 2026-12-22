import {
  CANCELLABLE_RELEASE_STATUSES,
  type PendingRelease,
  type Release,
  type ReleaseDetails,
  type RemovedFile,
  UPLOAD_LIMITS,
} from '@khoster/contracts';
import { InjectQueue } from '@nestjs/bullmq';
import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import busboy from 'busboy';
import type { Queue } from 'bullmq';
import type { Request } from 'express';
import { type Readable, Transform } from 'node:stream';
import { appInclude, AppsService, toApp } from '../apps/apps.service';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/decorators';
import { CONFIG, type Config } from '../config';
import { GitopsService } from '../gitops/gitops.service';
import { ReleaseNotifier } from '../notifications/release-notifier';
import type { Prisma, ReleaseStatus } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { RELEASES_QUEUE, type ReleaseJob, releaseJobOptions } from './releases.queue';
import { transition } from './transitions';
import { RateLimiter } from '../auth/rate-limiter';

const UPLOADS_PER_HOUR = 20;

type ReleaseRow = Prisma.ReleaseGetPayload<object>;

/** Statuses covered by the partial unique index releases_one_open_per_app. */
const OPEN: ReleaseStatus[] = [
  'UPLOADED',
  'VALIDATING',
  'BUILDING',
  'AWAITING_APPROVAL',
  'APPROVED',
  'DEPLOYING',
];

const notFound = () =>
  new NotFoundException({ code: 'RELEASE_NOT_FOUND', message: 'Release introuvable.' });
const tooLarge = () =>
  new HttpException(
    {
      code: 'UPLOAD_TOO_LARGE',
      message: `Le zip dépasse ${UPLOAD_LIMITS.zipBytes / 1024 / 1024} Mo.`,
    },
    HttpStatus.PAYLOAD_TOO_LARGE,
  );
const missingFile = () =>
  new BadRequestException({
    code: 'UPLOAD_MISSING',
    message: 'Envoie le zip dans le champ « file ».',
  });
const notAwaiting = () =>
  new ConflictException({
    code: 'RELEASE_NOT_AWAITING_APPROVAL',
    message: 'Cette release n’attend pas de validation.',
  });
const inProgress = () =>
  new ConflictException({
    code: 'RELEASE_IN_PROGRESS',
    message:
      'Une release est en cours de déploiement : attends la fin avant d’en déposer une autre.',
  });

@Injectable()
export class ReleasesService {
  private readonly logger = new Logger(ReleasesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly apps: AppsService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
    @Inject(CONFIG) private readonly config: Config,
    private readonly gitops: GitopsService,
    private readonly notifier: ReleaseNotifier,
    @InjectQueue(RELEASES_QUEUE) private readonly queue: Queue,
    private readonly limiter: RateLimiter,
  ) {
    queue.on('error', (err) => this.logger.error({ err }, 'Releases queue error'));
  }

  toRelease(release: ReleaseRow): Release {
    const { GITHUB_OWNER, GITHUB_BUILDS_REPO } = this.config;
    return {
      id: release.id,
      appId: release.appId,
      number: release.number,
      status: release.status,
      archiveSize: Number(release.archiveSize),
      removedFiles: release.removedFiles as unknown as RemovedFile[],
      prUrl: release.prNumber
        ? `https://github.com/${GITHUB_OWNER}/${GITHUB_BUILDS_REPO}/pull/${release.prNumber}`
        : null,
      buildRunUrl: release.buildRunUrl,
      imageRef: release.imageRef,
      imageDigest: release.imageDigest,
      failureReason: release.failureReason,
      reviewComment: release.reviewComment,
      rollbackOf: release.rollbackOf,
      createdAt: release.createdAt.toISOString(),
      updatedAt: release.updatedAt.toISOString(),
    };
  }

  async list(appId: string, user: AuthUser): Promise<Release[]> {
    const app = await this.apps.findOwned(appId, user);
    const releases = await this.prisma.release.findMany({
      where: { appId: app.id },
      orderBy: { number: 'desc' },
    });
    return releases.map((r) => this.toRelease(r));
  }

  async get(id: string, user: AuthUser): Promise<ReleaseDetails> {
    const release = await this.findOwned(id, user);
    const events = await this.prisma.releaseEvent.findMany({
      where: { releaseId: id },
      orderBy: { createdAt: 'asc' },
    });
    return {
      ...this.toRelease(release),
      events: events.map((e) => ({
        id: e.id,
        fromStatus: e.fromStatus,
        toStatus: e.toStatus,
        message: e.message,
        createdAt: e.createdAt.toISOString(),
      })),
    };
  }

  /**
   * Streams the zip to Garage, then records the release and queues process-upload. The open release
   * of the app, if any, is cancelled (its PR is closed by close-release).
   */
  async upload(appId: string, user: AuthUser, req: Request): Promise<Release> {
    const app = await this.apps.findOwned(appId, user);
    // Each upload costs GitHub requests shared by the whole platform (5000 an hour).
    await this.limiter.consume([`upload:user:${user.id}`], UPLOADS_PER_HOUR, 3600);
    if (Number(req.headers['content-length']) > UPLOAD_LIMITS.zipBytes + 1024 * 1024)
      throw tooLarge();
    const open = await this.prisma.release.findFirst({
      where: { appId: app.id, status: { in: OPEN } },
    });
    if (open && !CANCELLABLE_RELEASE_STATUSES.includes(open.status)) throw inProgress(); // fail before the upload

    const [{ id }] = await this.prisma.$queryRaw<{ id: string }[]>`SELECT uuidv7()::text AS id`;
    const key = `${id}.zip`;
    const size = await this.receive(req, key);

    let created: { release: ReleaseRow; cancelled?: ReleaseRow };
    try {
      created = await this.prisma.$transaction(async (tx) => {
        const locked = await tx.$queryRaw<unknown[]>`
          SELECT id FROM apps WHERE id = ${app.id}::uuid AND deleted_at IS NULL FOR UPDATE`;
        if (locked.length === 0)
          throw new NotFoundException({ code: 'APP_NOT_FOUND', message: 'App introuvable.' });
        const last = await tx.release.aggregate({
          where: { appId: app.id },
          _max: { number: true },
        });
        const number = (last._max.number ?? 0) + 1;
        const previous = await tx.release.findFirst({
          where: { appId: app.id, status: { in: OPEN } },
        });
        if (previous) {
          if (!CANCELLABLE_RELEASE_STATUSES.includes(previous.status)) throw inProgress();
          await transition(tx, previous.id, previous.status, 'CANCELLED', {
            message: `Remplacée par la release ${number}.`,
          });
        }
        const release = await tx.release.create({
          data: {
            id,
            appId: app.id,
            number,
            createdBy: user.id,
            archiveKey: key,
            archiveSize: size,
          },
        });
        await tx.releaseEvent.create({
          data: { releaseId: id, toStatus: 'UPLOADED', message: 'Zip reçu, validation à venir.' },
        });
        return { release, cancelled: previous ?? undefined };
      });
    } catch (err) {
      await this.deleteArchive(key, id);
      throw err;
    }

    await this.audit.log({
      actorId: user.id,
      action: 'release.created',
      targetType: 'release',
      targetId: id,
      metadata: { appId: app.id, number: created.release.number, size },
      ip: req.ip,
    });
    if (created.cancelled) await this.enqueue('close-release', created.cancelled.id);
    await this.enqueue('process-upload', id);
    return this.toRelease(created.release);
  }

  /** The user gives up on a release before its approval. */
  async cancel(id: string, user: AuthUser, ip?: string): Promise<Release> {
    const release = await this.findOwned(id, user);
    if (!CANCELLABLE_RELEASE_STATUSES.includes(release.status)) {
      throw new ConflictException({
        code: 'RELEASE_NOT_CANCELLABLE',
        message: 'Cette release ne peut plus être annulée.',
      });
    }
    await this.prisma.$transaction((tx) =>
      transition(tx, id, release.status, 'CANCELLED', { message: 'Annulée par l’utilisateur.' }),
    );
    await this.audit.log({
      actorId: user.id,
      action: 'release.cancelled',
      targetType: 'release',
      targetId: id,
      metadata: { appId: release.appId, number: release.number },
      ip,
    });
    await this.enqueue('close-release', id);
    return this.toRelease(await this.prisma.release.findUniqueOrThrow({ where: { id } }));
  }

  /**
   * Owner or admin: deploys again the image of a release that was live, without a build or a
   * review (it was reviewed then). A new release, APPROVED from the start, that approve-release
   * deploys without merging anything.
   */
  async rollback(id: string, user: AuthUser, ip?: string): Promise<Release> {
    const source = await this.findOwned(id, user);
    if (source.status !== 'SUPERSEDED' || !source.imageRef || !source.imageDigest) {
      throw new ConflictException({
        code: 'RELEASE_NOT_ROLLBACKABLE',
        message: 'Seule une version déjà remplacée peut être remise en ligne.',
      });
    }
    const open = await this.prisma.release.findFirst({
      where: { appId: source.appId, status: { in: OPEN } },
    });
    if (open && !CANCELLABLE_RELEASE_STATUSES.includes(open.status)) throw inProgress();

    const created = await this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<unknown[]>`
        SELECT id FROM apps WHERE id = ${source.appId}::uuid AND deleted_at IS NULL FOR UPDATE`;
      if (locked.length === 0)
        throw new NotFoundException({ code: 'APP_NOT_FOUND', message: 'App introuvable.' });
      const last = await tx.release.aggregate({
        where: { appId: source.appId },
        _max: { number: true },
      });
      const number = (last._max.number ?? 0) + 1;
      const previous = await tx.release.findFirst({
        where: { appId: source.appId, status: { in: OPEN } },
      });
      if (previous) {
        if (!CANCELLABLE_RELEASE_STATUSES.includes(previous.status)) throw inProgress();
        await transition(tx, previous.id, previous.status, 'CANCELLED', {
          message: `Remplacée par la release ${number}, retour à la version ${source.number}.`,
        });
      }
      const release = await tx.release.create({
        data: {
          appId: source.appId,
          number,
          status: 'APPROVED',
          createdBy: user.id,
          rollbackOf: source.id,
          imageRef: source.imageRef,
          imageDigest: source.imageDigest,
          buildRunUrl: source.buildRunUrl,
          gitTag: source.gitTag,
        },
      });
      await tx.releaseEvent.create({
        data: {
          releaseId: release.id,
          toStatus: 'APPROVED',
          message: `Retour à la version ${source.number}, déploiement en cours.`,
        },
      });
      return { release, cancelled: previous ?? undefined };
    });

    await this.audit.log({
      actorId: user.id,
      action: 'release.rolled_back',
      targetType: 'release',
      targetId: created.release.id,
      metadata: { appId: source.appId, number: created.release.number, from: source.number },
      ip,
    });
    if (created.cancelled) await this.enqueue('close-release', created.cancelled.id);
    try {
      await this.gitops.approveRelease(created.release.id);
    } catch (err) {
      // reconcile-releases queues an APPROVED release again after a minute.
      this.logger.error(
        { err, releaseId: created.release.id },
        `Could not queue approve-release for rollback ${created.release.id}`,
      );
    }
    return this.toRelease(created.release);
  }

  /** Admin: the releases built and waiting for a verdict, oldest first. */
  async pending(): Promise<PendingRelease[]> {
    const releases = await this.prisma.release.findMany({
      where: { status: 'AWAITING_APPROVAL', app: { deletedAt: null } },
      include: { app: { include: appInclude } },
      orderBy: { updatedAt: 'asc' },
    });
    return releases.map(({ app, ...release }) => ({ ...this.toRelease(release), app: toApp(app) }));
  }

  /**
   * Admin. APPROVED right away, then the gitops queue merges and deploys: a new upload or a
   * cancellation racing with the approval gets a conflict, never a cancelled release in gitops.
   */
  async approve(id: string, admin: AuthUser, ip?: string): Promise<Release> {
    const release = await this.findAwaiting(id);
    await this.prisma.$transaction((tx) =>
      transition(tx, id, 'AWAITING_APPROVAL', 'APPROVED', {
        message: 'Validée par l’admin.',
        data: { reviewedBy: admin.id, reviewedAt: new Date() },
      }),
    );
    await this.audit.log({
      actorId: admin.id,
      action: 'release.approved',
      targetType: 'release',
      targetId: id,
      metadata: { appId: release.appId, number: release.number },
      ip,
    });
    try {
      await this.gitops.approveRelease(id);
    } catch (err) {
      // ponytail: the release waits in APPROVED until reconcile-releases queues it again.
      this.logger.error({ err, releaseId: id }, `Could not queue approve-release for ${id}`);
    }
    return this.toRelease(await this.prisma.release.findUniqueOrThrow({ where: { id } }));
  }

  /** Admin. The comment goes to the user and on the PR, which close-release closes. */
  async reject(id: string, comment: string, admin: AuthUser, ip?: string): Promise<Release> {
    const release = await this.findAwaiting(id);
    await this.prisma.$transaction((tx) =>
      transition(tx, id, 'AWAITING_APPROVAL', 'REJECTED', {
        message: `Refusée : ${comment}`,
        data: { reviewedBy: admin.id, reviewedAt: new Date(), reviewComment: comment },
      }),
    );
    await this.audit.log({
      actorId: admin.id,
      action: 'release.rejected',
      targetType: 'release',
      targetId: id,
      metadata: { appId: release.appId, number: release.number },
      ip,
    });
    await this.enqueue('close-release', id);
    await this.notifier.notify(id, 'rejected');
    return this.toRelease(await this.prisma.release.findUniqueOrThrow({ where: { id } }));
  }

  private async findAwaiting(id: string): Promise<ReleaseRow> {
    const release = await this.prisma.release.findFirst({
      where: { id, app: { deletedAt: null } },
    });
    if (!release) throw notFound();
    if (release.status !== 'AWAITING_APPROVAL') throw notAwaiting();
    return release;
  }

  /** The release, if the user owns its (live) app or is admin. Otherwise 404. */
  private async findOwned(id: string, user: AuthUser): Promise<ReleaseRow> {
    const release = await this.prisma.release.findFirst({
      where: { id, app: { deletedAt: null } },
      include: { app: { select: { ownerId: true } } },
    });
    if (!release || (release.app.ownerId !== user.id && user.role !== 'ADMIN')) throw notFound();
    return release;
  }

  /**
   * A job that fails to be queued leaves the release where it is: logged, the release stays
   * visible in its status.
   */
  private async enqueue(
    name: 'process-upload' | 'close-release',
    releaseId: string,
  ): Promise<void> {
    const data: ReleaseJob = { releaseId };
    try {
      await this.queue.add(name, data, { ...releaseJobOptions, jobId: `${name}-${releaseId}` });
    } catch (err) {
      // ponytail: no reconcile-releases yet (M7), a lost job needs a manual requeue.
      this.logger.error(
        { err, releaseId, job: name },
        `Could not queue ${name} for release ${releaseId}`,
      );
    }
  }

  private async deleteArchive(key: string, releaseId: string): Promise<void> {
    await this.storage.delete(key).catch((err: unknown) => {
      this.logger.warn({ err, releaseId, key }, `Could not delete upload ${key} from Garage`);
    });
  }

  /** Streams the "file" part to Garage, at most UPLOAD_LIMITS.zipBytes. Returns its size. */
  private async receive(req: Request, key: string): Promise<number> {
    let parser: busboy.Busboy;
    try {
      parser = busboy({
        headers: req.headers,
        limits: { files: 1, fields: 0, parts: 1, fileSize: UPLOAD_LIMITS.zipBytes },
      });
    } catch {
      throw missingFile(); // not multipart
    }
    let upload: Promise<void> | undefined;
    let body: Readable | undefined;
    let size = 0;
    let truncated = false;

    const parsed = new Promise<void>((resolve, reject) => {
      parser.on('file', (name, stream) => {
        if (name !== 'file' || upload) return void stream.resume();
        // busboy cuts the file and ends the stream itself; destroying it here would stall the parser.
        stream.on('limit', () => (truncated = true));
        // Counted in the pipe: a 'data' listener would start the flow before the SDK reads it.
        const counter = new Transform({
          transform(chunk: Buffer, _enc, done) {
            size += chunk.length;
            done(null, chunk);
          },
        });
        body = counter; // destroyed if the client goes away, which fails the S3 upload
        upload = this.storage.upload(key, stream.pipe(counter));
        upload.catch(() => undefined); // awaited below
      });
      parser.on('close', resolve);
      parser.on('error', reject);
      req.on('close', () => {
        if (req.complete) return;
        const err = new Error('client aborted the upload');
        body?.destroy(err);
        reject(err);
      });
    });
    req.pipe(parser);

    try {
      await parsed;
      if (!upload) throw missingFile();
      await upload;
      if (truncated) throw tooLarge();
      if (size === 0) throw missingFile();
      return size;
    } catch (err) {
      await this.deleteArchive(key, key.replace('.zip', ''));
      if (truncated) throw tooLarge();
      throw err;
    }
  }
}

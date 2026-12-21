import type { ReleaseEmailKind, ReleaseProps } from '@khoster/emails';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { CONFIG, type Config } from '../config';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from './notifications.service';

/**
 * The emails of a release (PRD): to the admins when a build waits for them, to the owner on every
 * verdict. Called after the transition is committed, never inside it: a rolled-back transition
 * must not send anything.
 */
@Injectable()
export class ReleaseNotifier {
  private readonly logger = new Logger(ReleaseNotifier.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  /** Never throws: the release has already moved, a lost email is logged. */
  async notify(releaseId: string, kind: ReleaseEmailKind): Promise<void> {
    try {
      const release = await this.prisma.release.findUniqueOrThrow({
        where: { id: releaseId },
        include: {
          app: {
            select: {
              id: true,
              name: true,
              hostname: true,
              owner: { select: { email: true, status: true } },
            },
          },
          creator: { select: { displayName: true } },
        },
      });
      const owner = release.app.owner;
      const web = this.config.WEB_URL;
      const props: ReleaseProps = {
        kind,
        appName: release.app.name,
        releaseNumber: release.number,
        actionUrl:
          kind === 'awaitingApproval' ? `${web}/admin/releases` : `${web}/apps/${release.app.id}`,
        siteUrl: `https://${release.app.hostname}`,
        authorName: release.creator.displayName,
        reason: (kind === 'rejected' ? release.reviewComment : release.failureReason) ?? undefined,
        runUrl: release.buildRunUrl ?? undefined,
      };
      const recipients =
        kind === 'awaitingApproval'
          ? await this.prisma.user.findMany({
              where: { role: 'ADMIN', status: 'ACTIVE' },
              select: { email: true },
            })
          : owner.status === 'ACTIVE'
            ? [owner]
            : [];
      for (const { email } of recipients)
        await this.notifications.sendEmail(email, 'release', props);
    } catch (err) {
      this.logger.error(
        { err, releaseId, kind },
        `Could not queue the ${kind} email of ${releaseId}`,
      );
    }
  }
}

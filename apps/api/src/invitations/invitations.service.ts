import type {
  InvitationDetails,
  Invitation as InvitationDto,
  RegisterRequest,
} from '@khoster/contracts';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { AuthService, type RequestContext, type Session } from '../auth/auth.service';
import type { AuthUser } from '../auth/decorators';
import { hashPassword } from '../auth/password';
import { randomToken, sha256 } from '../auth/tokens';
import { CONFIG, type Config } from '../config';
import type { Invitation } from '../generated/prisma/client';
import { GitopsService } from '../gitops/gitops.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { slugFromEmail, UsersService } from '../users/users.service';

const INVITATION_TTL_MS = 7 * 24 * 3600 * 1000;

const toDto = (i: Invitation): InvitationDto => ({
  id: i.id,
  email: i.email,
  expiresAt: i.expiresAt.toISOString(),
  createdAt: i.createdAt.toISOString(),
});

// One message for unknown, expired, used and revoked: nothing to learn by probing tokens.
const invalidInvitation = () =>
  new BadRequestException({
    code: 'INVITATION_INVALID',
    message: 'This invitation link is invalid or has expired',
  });

const pending = () => ({ acceptedAt: null, revokedAt: null });

@Injectable()
export class InvitationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    private readonly users: UsersService,
    private readonly auth: AuthService,
    @Inject(CONFIG) private readonly config: Config,
    private readonly gitops: GitopsService,
  ) {}

  private readonly logger = new Logger(InvitationsService.name);

  /** Inviting an address again revokes its previous pending invitation. */
  async create(email: string, admin: AuthUser, ip?: string): Promise<InvitationDto> {
    if (await this.prisma.user.findUnique({ where: { email } })) {
      throw new ConflictException({
        code: 'EMAIL_TAKEN',
        message: 'A user already has this email',
      });
    }
    const token = randomToken();
    const [, invitation] = await this.prisma.$transaction([
      this.prisma.invitation.updateMany({
        where: { email, ...pending() },
        data: { revokedAt: new Date() },
      }),
      this.prisma.invitation.create({
        data: {
          email,
          tokenHash: sha256(token),
          invitedBy: admin.id,
          expiresAt: new Date(Date.now() + INVITATION_TTL_MS),
        },
      }),
    ]);
    const inviter = await this.users.findById(admin.id);
    await this.notifications.sendEmail(email, 'invitation', {
      inviterName: inviter?.displayName ?? 'Khoster',
      inviteUrl: `${this.config.WEB_URL}/invite/${token}`,
      expiresAt: invitation.expiresAt.toISOString(),
    });
    await this.audit.log({
      actorId: admin.id,
      action: 'user.invited',
      targetType: 'invitation',
      targetId: invitation.id,
      metadata: { email },
      ip,
    });
    return toDto(invitation);
  }

  async listPending(): Promise<InvitationDto[]> {
    const invitations = await this.prisma.invitation.findMany({
      where: pending(),
      orderBy: { createdAt: 'desc' },
    });
    return invitations.map(toDto);
  }

  async revoke(id: string, admin: AuthUser, ip?: string): Promise<void> {
    const { count } = await this.prisma.invitation.updateMany({
      where: { id, ...pending() },
      data: { revokedAt: new Date() },
    });
    if (count === 0)
      throw new NotFoundException({
        code: 'INVITATION_NOT_FOUND',
        message: 'No pending invitation with this id',
      });
    await this.audit.log({
      actorId: admin.id,
      action: 'invitation.revoked',
      targetType: 'invitation',
      targetId: id,
      ip,
    });
  }

  /** For the registration form: which email is invited, and a slug to start from. */
  async details(token: string): Promise<InvitationDetails> {
    const invitation = await this.findValid(token);
    return { email: invitation.email, suggestedSlug: slugFromEmail(invitation.email) };
  }

  async register(input: RegisterRequest, ctx: RequestContext): Promise<Session> {
    const invitation = await this.findValid(input.token);
    if (await this.prisma.user.findUnique({ where: { slug: input.slug } })) {
      throw new ConflictException({ code: 'SLUG_TAKEN', message: 'This name is already taken' });
    }
    const passwordHash = await hashPassword(input.password);

    const user = await this.prisma
      .$transaction(async (tx) => {
        // Conditional update: two registrations racing on one token cannot both win.
        const { count } = await tx.invitation.updateMany({
          where: { id: invitation.id, ...pending(), expiresAt: { gt: new Date() } },
          data: { acceptedAt: new Date() },
        });
        if (count === 0) throw invalidInvitation();
        return tx.user.create({
          data: {
            email: invitation.email,
            displayName: input.displayName,
            slug: input.slug,
            passwordHash,
          },
        });
      })
      .catch((error: unknown) => {
        if (error instanceof BadRequestException) throw error;
        // Unique violation lost to a concurrent registration (same slug or email).
        if ((error as { code?: string }).code === 'P2002') {
          throw new ConflictException({
            code: 'SLUG_TAKEN',
            message: 'This name is already taken',
          });
        }
        throw error;
      });

    await this.audit.log({
      actorId: user.id,
      action: 'user.registered',
      targetType: 'user',
      targetId: user.id,
      metadata: { invitationId: invitation.id },
      ip: ctx.ip,
    });
    // The account exists: a queue outage must not fail the registration. The tenant can be
    // created later with the backfill-tenants CLI command.
    await this.gitops.createTenant(user.id).catch((err: unknown) => {
      this.logger.error({ err, userId: user.id }, 'Tenant job not queued, run backfill-tenants');
    });
    return this.auth.startSession(user, ctx);
  }

  private async findValid(token: string): Promise<Invitation> {
    const invitation = await this.prisma.invitation.findUnique({
      where: { tokenHash: sha256(token) },
    });
    if (
      !invitation ||
      invitation.acceptedAt ||
      invitation.revokedAt ||
      invitation.expiresAt <= new Date()
    ) {
      throw invalidInvitation();
    }
    return invitation;
  }
}

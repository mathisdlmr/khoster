import type { PrismaService } from '../prisma/prisma.service';

/** Revokes every refresh token of a user (logout-all, password reset, account disabled). */
export async function revokeUserSessions(
  prisma: Pick<PrismaService, 'refreshToken'>,
  userId: string,
) {
  await prisma.refreshToken.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

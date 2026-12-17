import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';

/**
 * Tenant sites (*.mdlmr.fr) are same-site with the platform, so SameSite=Strict still sends the
 * refresh cookie on requests they trigger. Browsers label every request with Sec-Fetch-Site,
 * which a page cannot forge: only `same-origin` may reach the auth routes (ADR 0014).
 * A missing header means a non-browser client (curl, scripts), which carries no victim's cookie.
 */
@Injectable()
export class SameOriginGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const site = ctx.switchToHttp().getRequest<Request>().headers['sec-fetch-site'];
    if (site === undefined || site === 'same-origin') return true;
    throw new ForbiddenException({
      code: 'CROSS_SITE_REQUEST',
      message: 'Cross-site requests are not allowed',
    });
  }
}

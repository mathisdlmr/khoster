import {
  type ActiveSession,
  type AuthResponse,
  type ForgotPasswordRequest,
  forgotPasswordRequestSchema,
  type LoginRequest,
  loginRequestSchema,
  type ResetPasswordRequest,
  resetPasswordRequestSchema,
  type SessionUser,
} from '@khoster/contracts';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { SameOriginGuard } from './same-origin.guard';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { toSessionUser, UsersService } from '../users/users.service';
import { AuthService, type RequestContext } from './auth.service';
import { type AuthUser, CurrentUser, Public } from './decorators';
import { PasswordResetService } from './password-reset.service';
import { clearRefreshCookie, readRefreshCookie, setRefreshCookie } from './refresh-cookie';

export const context = (req: Request): RequestContext => ({
  ip: req.ip,
  userAgent: req.headers['user-agent'],
});

@UseGuards(SameOriginGuard)
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly users: UsersService,
    private readonly passwordReset: PasswordResetService,
  ) {}

  @Public()
  @Post('forgot-password')
  @HttpCode(204)
  async forgotPassword(
    @Body(new ZodValidationPipe(forgotPasswordRequestSchema)) body: ForgotPasswordRequest,
    @Req() req: Request,
  ): Promise<void> {
    await this.passwordReset.request(body, context(req));
  }

  @Public()
  @Post('reset-password')
  @HttpCode(204)
  async resetPassword(
    @Body(new ZodValidationPipe(resetPasswordRequestSchema)) body: ResetPasswordRequest,
    @Req() req: Request,
  ): Promise<void> {
    await this.passwordReset.reset(body, context(req));
  }

  @Public()
  @Post('login')
  @HttpCode(200)
  async login(
    @Body(new ZodValidationPipe(loginRequestSchema)) body: LoginRequest,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    const session = await this.auth.login(body, context(req));
    setRefreshCookie(res, session.refreshToken);
    return session.response;
  }

  @Public()
  @Post('refresh')
  @HttpCode(200)
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    const token = readRefreshCookie(req);
    if (!token) throw new UnauthorizedException({ code: 'INVALID_SESSION', message: 'No session' });
    try {
      const session = await this.auth.refresh(token, context(req));
      setRefreshCookie(res, session.refreshToken);
      return session.response;
    } catch (error) {
      // Only a dead session clears the cookie: a transient 5xx must not log the user out.
      if (error instanceof UnauthorizedException) clearRefreshCookie(res);
      throw error;
    }
  }

  @Public()
  @Post('logout')
  @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    await this.auth.logout(readRefreshCookie(req), context(req));
    clearRefreshCookie(res);
  }

  @Post('logout-all')
  @HttpCode(204)
  async logoutAll(
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.auth.logoutAll(user.id, context(req));
    clearRefreshCookie(res);
  }

  @Get('sessions')
  sessions(@CurrentUser() user: AuthUser, @Req() req: Request): Promise<ActiveSession[]> {
    return this.auth.sessions(user.id, readRefreshCookie(req));
  }

  @Delete('sessions/:id')
  @HttpCode(204)
  revokeSession(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ): Promise<void> {
    return this.auth.revokeSession(user.id, id, context(req));
  }

  @Get('me')
  async me(@CurrentUser() user: AuthUser): Promise<SessionUser> {
    const found = await this.users.findById(user.id);
    if (!found) throw new UnauthorizedException();
    return toSessionUser(found);
  }
}

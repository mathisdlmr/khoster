import {
  type AuthResponse,
  type CreateInvitationRequest,
  createInvitationRequestSchema,
  type Invitation,
  type InvitationDetails,
  type InvitationTokenRequest,
  invitationTokenRequestSchema,
  type RegisterRequest,
  registerRequestSchema,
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
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { SameOriginGuard } from '../auth/same-origin.guard';
import { context } from '../auth/auth.controller';
import { type AuthUser, CurrentUser, Public, Roles } from '../auth/decorators';
import { setRefreshCookie } from '../auth/refresh-cookie';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { InvitationsService } from './invitations.service';

@Roles('ADMIN')
@Controller('invitations')
export class InvitationsController {
  constructor(private readonly invitations: InvitationsService) {}

  @Post()
  create(
    @Body(new ZodValidationPipe(createInvitationRequestSchema)) body: CreateInvitationRequest,
    @CurrentUser() admin: AuthUser,
    @Req() req: Request,
  ): Promise<Invitation> {
    return this.invitations.create(body.email, admin, req.ip);
  }

  @Get()
  list(): Promise<Invitation[]> {
    return this.invitations.listPending();
  }

  @Delete(':id')
  @HttpCode(204)
  revoke(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() admin: AuthUser,
    @Req() req: Request,
  ) {
    return this.invitations.revoke(id, admin, req.ip);
  }
}

/** Public: the invitation token is the credential. */
@UseGuards(SameOriginGuard)
@Public()
@Controller('auth')
export class RegistrationController {
  constructor(private readonly invitations: InvitationsService) {}

  @Post('invitation')
  @HttpCode(200)
  details(
    @Body(new ZodValidationPipe(invitationTokenRequestSchema)) body: InvitationTokenRequest,
  ): Promise<InvitationDetails> {
    return this.invitations.details(body.token);
  }

  @Post('register')
  async register(
    @Body(new ZodValidationPipe(registerRequestSchema)) body: RegisterRequest,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    const session = await this.invitations.register(body, context(req));
    setRefreshCookie(res, session.refreshToken);
    return session.response;
  }
}

import {
  type PendingRelease,
  type RejectReleaseRequest,
  type Release,
  type ReleaseDetails,
  rejectReleaseSchema,
} from '@khoster/contracts';
import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { type AuthUser, CurrentUser, Roles } from '../auth/decorators';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { ReleasesService } from './releases.service';

@Controller()
export class ReleasesController {
  constructor(private readonly releases: ReleasesService) {}

  /** Multipart, the zip in the "file" field. 202: validation runs in the worker. */
  @Post('apps/:id/releases')
  @HttpCode(202)
  upload(
    @Param('id', ParseUUIDPipe) appId: string,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ): Promise<Release> {
    return this.releases.upload(appId, user, req);
  }

  @Get('apps/:id/releases')
  list(
    @Param('id', ParseUUIDPipe) appId: string,
    @CurrentUser() user: AuthUser,
  ): Promise<Release[]> {
    return this.releases.list(appId, user);
  }

  /** Declared before releases/:id, which would take "pending" for an id. */
  @Get('releases/pending')
  @Roles('ADMIN')
  pending(): Promise<PendingRelease[]> {
    return this.releases.pending();
  }

  @Get('releases/:id')
  get(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<ReleaseDetails> {
    return this.releases.get(id, user);
  }

  @Post('releases/:id/cancel')
  @HttpCode(200)
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ): Promise<Release> {
    return this.releases.cancel(id, user, req.ip);
  }

  @Post('releases/:id/rollback')
  @HttpCode(201)
  rollback(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ): Promise<Release> {
    return this.releases.rollback(id, user, req.ip);
  }

  @Post('releases/:id/approve')
  @Roles('ADMIN')
  @HttpCode(200)
  approve(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() admin: AuthUser,
    @Req() req: Request,
  ): Promise<Release> {
    return this.releases.approve(id, admin, req.ip);
  }

  @Post('releases/:id/reject')
  @Roles('ADMIN')
  @HttpCode(200)
  reject(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(rejectReleaseSchema)) body: RejectReleaseRequest,
    @CurrentUser() admin: AuthUser,
    @Req() req: Request,
  ): Promise<Release> {
    return this.releases.reject(id, body.comment, admin, req.ip);
  }
}

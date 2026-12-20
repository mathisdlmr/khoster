import type { Release, ReleaseDetails } from '@khoster/contracts';
import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { type AuthUser, CurrentUser } from '../auth/decorators';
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
}

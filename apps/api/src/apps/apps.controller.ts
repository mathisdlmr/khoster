import {
  type App,
  type AppActivity,
  type AppActivityQuery,
  appActivityQuerySchema,
  type AppLogsQuery,
  appLogsQuerySchema,
  type LogLine,
  type CreateAppRequest,
  createAppRequestSchema,
  type PutSecretRequest,
  putSecretRequestSchema,
  type PutVariableRequest,
  putVariableRequestSchema,
  secretKeySchema,
  type UpdateAppRequest,
  updateAppRequestSchema,
} from '@khoster/contracts';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { type AuthUser, CurrentUser } from '../auth/decorators';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { ActivityService } from '../activity/activity.service';
import { LogsService } from '../logs/logs.service';
import { AppsService, toApp } from './apps.service';

/** The caller's apps. An admin can read and change any app by id. */
@Controller('apps')
export class AppsController {
  constructor(
    private readonly apps: AppsService,
    private readonly siteLogs: LogsService,
    private readonly siteActivity: ActivityService,
  ) {}

  @Get()
  list(@CurrentUser() user: AuthUser): Promise<App[]> {
    return this.apps.list(user);
  }

  @Post()
  create(
    @Body(new ZodValidationPipe(createAppRequestSchema)) body: CreateAppRequest,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ): Promise<App> {
    return this.apps.create(body, user, req.ip);
  }

  /** The site's logs from Loki, filtered on the app server-side (spec 05). */
  @Get(':id/logs')
  async logs(
    @Param('id', ParseUUIDPipe) id: string,
    @Query(new ZodValidationPipe(appLogsQuerySchema)) query: AppLogsQuery,
    @CurrentUser() user: AuthUser,
  ): Promise<LogLine[]> {
    const app = await this.apps.findOwned(id, user);
    return this.siteLogs.read(app.owner.slug, app.slug, query);
  }

  @Get(':id/activity')
  async activity(
    @Param('id', ParseUUIDPipe) id: string,
    @Query(new ZodValidationPipe(appActivityQuerySchema)) query: AppActivityQuery,
    @CurrentUser() user: AuthUser,
  ): Promise<AppActivity> {
    const app = await this.apps.findOwned(id, user);
    return this.siteActivity.read(app.owner.slug, app.slug, query);
  }

  @Get(':id')
  async get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser): Promise<App> {
    return toApp(await this.apps.findOwned(id, user));
  }

  @Put(':id/variables/:key')
  putVariable(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('key', new ZodValidationPipe(secretKeySchema)) key: string,
    @Body(new ZodValidationPipe(putVariableRequestSchema)) body: PutVariableRequest,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ): Promise<App> {
    return this.apps.putVariable(id, key, body.value, user, req.ip);
  }

  @Delete(':id/variables/:key')
  deleteVariable(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('key', new ZodValidationPipe(secretKeySchema)) key: string,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ): Promise<App> {
    return this.apps.deleteVariable(id, key, user, req.ip);
  }

  @Put(':id/secrets/:key')
  putSecret(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('key', new ZodValidationPipe(secretKeySchema)) key: string,
    @Body(new ZodValidationPipe(putSecretRequestSchema)) body: PutSecretRequest,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ): Promise<App> {
    return this.apps.putSecret(id, key, body.value, user, req.ip);
  }

  @Delete(':id/secrets/:key')
  deleteSecret(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('key', new ZodValidationPipe(secretKeySchema)) key: string,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ): Promise<App> {
    return this.apps.deleteSecret(id, key, user, req.ip);
  }

  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updateAppRequestSchema)) body: UpdateAppRequest,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ): Promise<App> {
    return this.apps.update(id, body, user, req.ip);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ): Promise<void> {
    return this.apps.remove(id, user, req.ip);
  }
}

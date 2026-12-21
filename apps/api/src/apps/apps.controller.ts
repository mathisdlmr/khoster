import {
  type App,
  type CreateAppRequest,
  createAppRequestSchema,
  type PutSecretRequest,
  putSecretRequestSchema,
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
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { type AuthUser, CurrentUser } from '../auth/decorators';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { AppsService, toApp } from './apps.service';

/** The caller's apps. An admin can read and change any app by id. */
@Controller('apps')
export class AppsController {
  constructor(private readonly apps: AppsService) {}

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

  @Get(':id')
  async get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser): Promise<App> {
    return toApp(await this.apps.findOwned(id, user));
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

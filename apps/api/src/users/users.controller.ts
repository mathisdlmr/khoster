import {
  type AdminUser,
  type App,
  type Quota,
  quotaSchema,
  type QuotaUsage,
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
  Put,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { type AuthUser, CurrentUser, Roles } from '../auth/decorators';
import { AppsService } from '../apps/apps.service';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { QuotaService } from './quota';
import { UsersService } from './users.service';

@Roles('ADMIN')
@Controller('users')
export class UsersController {
  constructor(
    private readonly users: UsersService,
    private readonly apps: AppsService,
    private readonly quotas: QuotaService,
  ) {}

  @Get(':id/quota')
  quota(@Param('id', ParseUUIDPipe) id: string): Promise<QuotaUsage> {
    return this.quotas.read(id);
  }

  @Put(':id/quota')
  setQuota(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(quotaSchema)) body: Quota,
    @CurrentUser() admin: AuthUser,
    @Req() req: Request,
  ): Promise<QuotaUsage> {
    return this.quotas.update(id, body, admin, req.ip);
  }

  @Get()
  list(): Promise<AdminUser[]> {
    return this.users.list();
  }

  /** The apps of a user, as the user sees them on their home page. */
  @Get(':id/apps')
  userApps(@Param('id', ParseUUIDPipe) id: string): Promise<App[]> {
    return this.apps.listByOwner(id);
  }

  @Post(':id/disable')
  @HttpCode(200)
  disable(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() admin: AuthUser,
    @Req() req: Request,
  ) {
    return this.users.setStatus(id, 'DISABLED', admin, req.ip);
  }

  /** Deletes the account, its apps, sites and secrets (spec 05). Not an admin account. */
  @Delete(':id')
  @HttpCode(204)
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() admin: AuthUser,
    @Req() req: Request,
  ): Promise<void> {
    return this.users.remove(id, admin, req.ip);
  }

  @Post(':id/enable')
  @HttpCode(200)
  enable(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() admin: AuthUser,
    @Req() req: Request,
  ) {
    return this.users.setStatus(id, 'ACTIVE', admin, req.ip);
  }
}

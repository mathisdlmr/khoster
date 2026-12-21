import type { AdminUser } from '@khoster/contracts';
import { Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { type AuthUser, CurrentUser, Roles } from '../auth/decorators';
import { UsersService } from './users.service';

@Roles('ADMIN')
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  list(): Promise<AdminUser[]> {
    return this.users.list();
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

import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { AppsModule } from '../apps/apps.module';
import { GitopsModule } from '../gitops/gitops.module';
import { InfisicalModule } from '../infisical/infisical.service';
import { RELEASES_QUEUE } from '../releases/releases.queue';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

@Module({
  imports: [
    BullModule.registerQueue({ name: RELEASES_QUEUE }),
    GitopsModule,
    InfisicalModule,
    AppsModule,
  ],
  controllers: [UsersController],
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}

import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { ActivityModule } from '../activity/activity.service';
import { AppsModule } from '../apps/apps.module';
import { GitopsModule } from '../gitops/gitops.module';
import { InfisicalModule } from '../infisical/infisical.service';
import { RELEASES_QUEUE } from '../releases/releases.queue';
import { UsersController } from './users.controller';
import { QuotaController, QuotaService } from './quota';
import { UsersService } from './users.service';

@Module({
  imports: [
    BullModule.registerQueue({ name: RELEASES_QUEUE }),
    GitopsModule,
    InfisicalModule,
    AppsModule,
    ActivityModule,
  ],
  controllers: [UsersController, QuotaController],
  providers: [UsersService, QuotaService],
  exports: [UsersService],
})
export class UsersModule {}

import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { GitopsProcessor } from './gitops.processor';
import { GITOPS_QUEUE } from './gitops.queue';
import { GitopsService } from './gitops.service';

const queue = BullModule.registerQueue({ name: GITOPS_QUEUE });

/** api and CLI: enqueue commits. */
@Module({ imports: [queue], providers: [GitopsService], exports: [GitopsService] })
export class GitopsModule {}

/** worker: commit, one job at a time. */
@Module({ imports: [queue], providers: [GitopsProcessor] })
export class GitopsWorkerModule {}

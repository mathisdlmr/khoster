import { Module } from '@nestjs/common';
import { ConfigModule } from './config';
import { loggingModule } from './logging';

// BullMQ processors are registered here.
@Module({ imports: [ConfigModule, loggingModule] })
export class WorkerModule {}

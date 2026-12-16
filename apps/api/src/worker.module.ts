import { Module } from '@nestjs/common';
import { ConfigModule } from './config';

// BullMQ processors are registered here.
@Module({ imports: [ConfigModule] })
export class WorkerModule {}

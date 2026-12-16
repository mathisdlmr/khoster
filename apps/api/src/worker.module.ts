import { Module } from '@nestjs/common';
import { ConfigModule } from './config';
import { loggingModule } from './logging';
import { PrismaModule } from './prisma/prisma.service';

// BullMQ processors are registered here.
@Module({ imports: [ConfigModule, loggingModule, PrismaModule] })
export class WorkerModule {}

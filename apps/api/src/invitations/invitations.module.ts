import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { UsersModule } from '../users/users.module';
import { InvitationsController, RegistrationController } from './invitations.controller';
import { InvitationsService } from './invitations.service';

@Module({
  imports: [AuthModule, UsersModule, NotificationsModule],
  controllers: [InvitationsController, RegistrationController],
  providers: [InvitationsService],
})
export class InvitationsModule {}

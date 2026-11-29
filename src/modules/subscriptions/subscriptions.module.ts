import { Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module';
import { StripeService } from './stripe.service';
import { SubscriptionsController } from './subscriptions.controller';
import { SubscriptionsRepository } from './subscriptions.repository';
import { SubscriptionsService } from './subscriptions.service';

@Module({
  imports: [UsersModule],
  controllers: [SubscriptionsController],
  providers: [SubscriptionsService, SubscriptionsRepository, StripeService],
  exports: [SubscriptionsService],
})
export class SubscriptionsModule {}

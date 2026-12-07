import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { CacheModule } from './common/services/cache/cache.module';
import { RateLimitModule } from './common/services/rate-limit/rate-limit.module';
import { Env, envSchema } from './configs/env.schema';
import { DatabaseModule } from './database/database.module';
import { AuthModule } from './modules/auth/auth.module';
import { ShopeeModule } from './modules/integrations/shopee/shopee.module';
import { MailModule } from './modules/mail/mail.module';
import { OrdersModule } from './modules/orders/orders.module';
import { OrdersReportModule } from './modules/orders-report/orders-report.module';
import { ProductsModule } from './modules/products/products.module';
import { ProductsSyncModule } from './modules/products-sync/products-sync.module';
import { ShopsModule } from './modules/shops/shops.module';
import { SubscriptionsModule } from './modules/subscriptions/subscriptions.module';
import { UsersModule } from './modules/users/users.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validate: (env) => envSchema.parse(env),
    }),
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService<Env>) => ({
        connection: {
          url: configService.getOrThrow<string>('REDIS_URL'),
          maxRetriesPerRequest: null,
        },
      }),
    }),
    DatabaseModule,
    MailModule,
    UsersModule,
    ShopeeModule,
    ShopsModule,
    ProductsModule,
    ProductsSyncModule,
    RateLimitModule,
    CacheModule,
    AuthModule,
    OrdersModule,
    OrdersReportModule,
    SubscriptionsModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}

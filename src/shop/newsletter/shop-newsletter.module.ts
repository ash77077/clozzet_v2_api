import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import { MailerModule } from '@nestjs-modules/mailer';
import { ShopSubscriber, ShopSubscriberSchema } from './schemas/shop-subscriber.schema';
import { ShopCampaign, ShopCampaignSchema } from './schemas/shop-campaign.schema';
import { ShopProduct, ShopProductSchema } from '../products/schemas/shop-product.schema';
import { ShopCategory, ShopCategorySchema } from '../categories/schemas/shop-category.schema';
import { ShopNewsletterService } from './shop-newsletter.service';
import {
  ShopNewsletterAdminController,
  ShopNewsletterPublicController,
} from './shop-newsletter.controller';

@Module({
  imports: [
    ConfigModule,
    MongooseModule.forFeature([
      { name: ShopSubscriber.name, schema: ShopSubscriberSchema },
      { name: ShopCampaign.name, schema: ShopCampaignSchema },
      { name: ShopProduct.name, schema: ShopProductSchema },
      { name: ShopCategory.name, schema: ShopCategorySchema },
    ]),
    // Same SMTP settings as ShopNotificationsModule (MailerModule is not global).
    MailerModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: (configService: ConfigService) => ({
        transport: {
          host: configService.get<string>('SMTP_HOST', 'smtp.gmail.com'),
          port: configService.get<number>('SMTP_PORT', 587),
          secure: false,
          auth: {
            user: configService.get<string>('SMTP_USER'),
            pass: configService.get<string>('SMTP_PASS'),
          },
          tls: { rejectUnauthorized: false },
        },
        defaults: {
          from: `"CLOZZET" <${configService.get<string>('SMTP_FROM', 'noreply@clozzet.am')}>`,
        },
      }),
      inject: [ConfigService],
    }),
  ],
  controllers: [ShopNewsletterPublicController, ShopNewsletterAdminController],
  providers: [ShopNewsletterService],
})
export class ShopNewsletterModule {}

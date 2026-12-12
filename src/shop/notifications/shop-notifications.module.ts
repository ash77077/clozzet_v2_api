import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import { MailerModule } from '@nestjs-modules/mailer';
import {
  ShopSettings,
  ShopSettingsSchema,
} from '../settings/schemas/shop-settings.schema';
import { ShopNotificationsService } from './shop-notifications.service';

@Module({
  imports: [
    ConfigModule,
    MongooseModule.forFeature([
      { name: ShopSettings.name, schema: ShopSettingsSchema },
    ]),
    // Mirror the UsersModule mailer config so this module can send emails on
    // its own. MailerModule is not global, so we register it locally here.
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
  providers: [ShopNotificationsService],
  exports: [ShopNotificationsService],
})
export class ShopNotificationsModule {}

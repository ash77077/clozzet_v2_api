import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { MailerModule } from '@nestjs-modules/mailer';
import { ShopAuthController } from './shop-auth.controller';
import { ShopAuthService } from './shop-auth.service';
import { ShopJwtStrategy } from './shop-jwt.strategy';
import { ShopJwtAuthGuard } from './shop-jwt-auth.guard';
import { ShopCustomersModule } from '../shop-customers/shop-customers.module';

@Module({
  imports: [
    PassportModule,
    ConfigModule,
    JwtModule.registerAsync({
      imports: [ConfigModule],
      useFactory: async (configService: ConfigService) => ({
        secret:
          configService.get<string>('shopJwt.secret') || 'shop-secret-key',
        signOptions: {
          expiresIn:
            configService.get<string>('shopJwt.expiresIn') || '15m',
        },
      }),
      inject: [ConfigService],
    }),
    MailerModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: async (configService: ConfigService) => ({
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
    ShopCustomersModule,
  ],
  controllers: [ShopAuthController],
  providers: [ShopAuthService, ShopJwtStrategy, ShopJwtAuthGuard],
  exports: [ShopAuthService, ShopJwtStrategy, ShopJwtAuthGuard],
})
export class ShopAuthModule {}

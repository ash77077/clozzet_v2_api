import {
  BadRequestException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { MailerService } from '@nestjs-modules/mailer';
import axios from 'axios';
import { ShopCustomersService } from '../shop-customers/shop-customers.service';
import { ShopCustomerDocument } from '../shop-customers/schemas/shop-customer.schema';

export interface ShopTokens {
  accessToken: string;
  refreshToken: string;
}

@Injectable()
export class ShopAuthService {
  private readonly logger = new Logger(ShopAuthService.name);

  constructor(
    private readonly jwtService: JwtService,
    private readonly config: ConfigService,
    private readonly customers: ShopCustomersService,
    private readonly mailer: MailerService,
  ) {}

  signTokens(customer: ShopCustomerDocument): ShopTokens {
    const sub = (customer._id as any).toString();
    const accessToken = this.jwtService.sign(
      { sub, email: customer.email, aud: 'shop' },
      {
        secret:
          this.config.get<string>('shopJwt.secret') || 'shop-secret-key',
        expiresIn: this.config.get<string>('shopJwt.expiresIn') || '15m',
      },
    );
    const refreshToken = this.jwtService.sign(
      { sub, aud: 'shop-refresh' },
      {
        secret:
          this.config.get<string>('shopJwt.refreshSecret') ||
          'shop-refresh-secret-key',
        expiresIn:
          this.config.get<string>('shopJwt.refreshExpiresIn') || '30d',
      },
    );
    return { accessToken, refreshToken };
  }

  async refreshAccessToken(refreshToken: string): Promise<ShopTokens> {
    let payload: any;
    try {
      payload = this.jwtService.verify(refreshToken, {
        secret:
          this.config.get<string>('shopJwt.refreshSecret') ||
          'shop-refresh-secret-key',
      });
    } catch {
      throw new UnauthorizedException('Invalid refresh token');
    }

    if (payload.aud !== 'shop-refresh') {
      throw new UnauthorizedException('Invalid refresh token');
    }

    const customer = await this.customers.findById(payload.sub);
    if (!customer) {
      throw new UnauthorizedException('Invalid refresh token');
    }

    return this.signTokens(customer);
  }

  async googleLogin(idToken: string): Promise<ShopCustomerDocument> {
    const clientId = this.config.get<string>('google.shopClientId');
    if (!clientId) {
      throw new BadRequestException('Google auth not configured');
    }

    let tokenInfo: any;
    try {
      const resp = await axios.get(
        'https://oauth2.googleapis.com/tokeninfo',
        { params: { id_token: idToken } },
      );
      tokenInfo = resp.data;
    } catch {
      throw new UnauthorizedException('Invalid Google token');
    }

    if (!tokenInfo || tokenInfo.aud !== clientId) {
      throw new UnauthorizedException('Invalid Google token');
    }
    if (!tokenInfo.sub || !tokenInfo.email) {
      throw new UnauthorizedException('Invalid Google token');
    }
    if (tokenInfo.email_verified === 'false' || tokenInfo.email_verified === false) {
      throw new UnauthorizedException('Google email not verified');
    }

    return this.customers.findOrCreateByProvider(
      'google',
      tokenInfo.sub,
      tokenInfo.email,
      tokenInfo.given_name,
      tokenInfo.family_name,
    );
  }

  async appleLogin(
    identityToken: string,
    firstName?: string,
    lastName?: string,
  ): Promise<ShopCustomerDocument> {
    const serviceId = this.config.get<string>('apple.serviceId');
    if (!serviceId) {
      throw new BadRequestException('Apple auth not configured');
    }

    // TODO: `jose` is not installed. Full verification (signature + aud +
    // iss) requires it. Install `jose` and verify against Apple's JWKS at
    // https://appleid.apple.com/auth/keys. Until then we refuse because
    // serviceId check above gates this whole path.
    throw new BadRequestException(
      'Apple auth not yet implemented: jose dependency missing',
    );

    // Intentionally unreachable but kept for future implementation hint:
    // return this.customers.findOrCreateByProvider(
    //   'apple',
    //   sub,
    //   email,
    //   firstName,
    //   lastName,
    // );
  }

  async sendEmailCode(email: string, lang: string): Promise<void> {
    const code = Math.floor(100000 + Math.random() * 900000).toString();
    await this.customers.setEmailCode(email, code);

    const subjectByLang: Record<string, string> = {
      hy: 'Ձեր Clozzet կոդը',
      ru: 'Ваш код Clozzet',
      en: 'Your Clozzet code',
    };
    const bodyByLang: Record<string, string> = {
      hy: `Ձեր հաստատման կոդն է՝ ${code}\n\nՎավեր է 10 րոպե։`,
      ru: `Ваш код подтверждения: ${code}\n\nДействителен 10 минут.`,
      en: `Your verification code is: ${code}\n\nValid for 10 minutes.`,
    };

    const key = (lang || 'en').toLowerCase();
    const subject = subjectByLang[key] || subjectByLang.en;
    const text = bodyByLang[key] || bodyByLang.en;

    try {
      await this.mailer.sendMail({
        to: email,
        subject,
        text,
      });
    } catch (err) {
      // Don't leak mailer failure details. Log server-side without the code.
      this.logger.error(
        `Failed to send verification email to ${email}`,
        (err as Error)?.message,
      );
    }
  }

  async verifyEmailCode(
    email: string,
    code: string,
  ): Promise<ShopCustomerDocument> {
    const customer = await this.customers.verifyEmailCode(email, code);
    // Ensure lastLoginAt and provider linkage.
    return this.customers.findOrCreateByProvider(
      'email',
      customer.email,
      customer.email,
      customer.firstName,
      customer.lastName,
    );
  }
}

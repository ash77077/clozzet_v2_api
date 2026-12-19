import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ShopAuthService } from './shop-auth.service';
import { GoogleLoginDto } from './dto/google-login.dto';
import { AppleLoginDto } from './dto/apple-login.dto';
import { EmailCodeRequestDto } from './dto/email-code-request.dto';
import { EmailCodeVerifyDto } from './dto/email-code-verify.dto';
import { RefreshTokenDto } from './dto/refresh-token.dto';
import { ShopCustomerDocument } from '../shop-customers/schemas/shop-customer.schema';

function publicCustomer(c: ShopCustomerDocument) {
  return {
    _id: (c._id as any).toString(),
    email: c.email,
    firstName: c.firstName,
    lastName: c.lastName,
    phone: c.phone,
  };
}

@ApiTags('shop-auth')
@Controller('shop/auth')
export class ShopAuthController {
  constructor(private readonly service: ShopAuthService) {}

  @Post('login/google')
  @HttpCode(HttpStatus.OK)
  async googleLogin(@Body() dto: GoogleLoginDto) {
    const customer = await this.service.googleLogin(dto.idToken);
    const tokens = this.service.signTokens(customer);
    return { ...tokens, customer: publicCustomer(customer) };
  }

  @Post('login/apple')
  @HttpCode(HttpStatus.OK)
  async appleLogin(@Body() dto: AppleLoginDto) {
    const customer = await this.service.appleLogin(
      dto.identityToken,
      dto.firstName,
      dto.lastName,
    );
    const tokens = this.service.signTokens(customer);
    return { ...tokens, customer: publicCustomer(customer) };
  }

  // TODO: apply ThrottlerGuard (5/min per IP) once @nestjs/throttler is
  // added to the project. Skipping to avoid breaking compilation.
  @Post('login/email/request-code')
  @HttpCode(HttpStatus.OK)
  async requestEmailCode(@Body() dto: EmailCodeRequestDto) {
    // Never reveal whether the email exists.
    await this.service.sendEmailCode(dto.email, dto.lang || 'en');
    return { message: 'Code sent' };
  }

  @Post('login/email/verify')
  @HttpCode(HttpStatus.OK)
  async verifyEmailCode(@Body() dto: EmailCodeVerifyDto) {
    const customer = await this.service.verifyEmailCode(dto.email, dto.code);
    const tokens = this.service.signTokens(customer);
    return { ...tokens, customer: publicCustomer(customer) };
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(@Body() dto: RefreshTokenDto) {
    return this.service.refreshAccessToken(dto.refreshToken);
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  logout() {
    // Stateless JWT: no server-side session to invalidate yet.
    return { message: 'Logged out' };
  }
}

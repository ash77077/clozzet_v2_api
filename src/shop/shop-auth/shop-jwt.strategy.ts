import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  ShopCustomer,
  ShopCustomerDocument,
} from '../shop-customers/schemas/shop-customer.schema';

export interface ShopJwtPayload {
  sub: string;
  email: string;
  aud: string;
}

@Injectable()
export class ShopJwtStrategy extends PassportStrategy(Strategy, 'shop-jwt') {
  constructor(
    private readonly config: ConfigService,
    @InjectModel(ShopCustomer.name)
    private readonly customerModel: Model<ShopCustomerDocument>,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: config.get<string>('shopJwt.secret') || 'shop-secret-key',
      audience: 'shop',
    });
  }

  async validate(payload: ShopJwtPayload) {
    if (payload.aud !== 'shop') {
      throw new UnauthorizedException('Invalid token audience');
    }
    const customer = await this.customerModel.findById(payload.sub).lean();
    if (!customer) {
      throw new UnauthorizedException('Customer not found');
    }
    return { customerId: payload.sub, email: payload.email };
  }
}

import { Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';

@Injectable()
export class ShopJwtAuthGuard extends AuthGuard('shop-jwt') {}

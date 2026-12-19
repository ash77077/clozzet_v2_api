import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { ShopOrdersService } from './shop-orders.service';
import { CartQuoteDto } from './dto/cart-quote.dto';
import { CreateOrderDto } from './dto/create-order.dto';

@ApiTags('shop')
@Controller('shop')
export class ShopOrdersPublicController {
  constructor(private readonly service: ShopOrdersService) {}

  @Post('cart/quote')
  quote(@Body() dto: CartQuoteDto) {
    return this.service.quoteCart(dto);
  }

  @Post('orders')
  create(@Body() dto: CreateOrderDto) {
    return this.service.createOrder(dto);
  }

  @Get('orders/:orderNumber')
  getOne(
    @Param('orderNumber') orderNumber: string,
    @Query('token') token: string,
  ) {
    return this.service.getOrder(orderNumber, token);
  }

  /**
   * Bank return URL. ACBA (or the mock, as a fallback route) redirects the
   * browser here after payment. We verify the access token, pull live
   * status from the provider, and send the user to the Angular order
   * result page. Errors just bounce back to the shop landing.
   */
  @Get('payments/return')
  async paymentReturn(
    @Query('orderNumber') orderNumber: string,
    @Query('token') accessToken: string,
    @Res() res: Response,
  ): Promise<void> {
    try {
      const { redirectUrl } = await this.service.processPaymentReturn(
        orderNumber,
        accessToken,
      );
      res.redirect(302, redirectUrl);
    } catch {
      res.redirect(302, '/hy/shop');
    }
  }
}

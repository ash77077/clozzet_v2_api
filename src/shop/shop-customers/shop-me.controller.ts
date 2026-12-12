import {
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Request,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ShopCustomersService } from './shop-customers.service';
import { ShopJwtAuthGuard } from '../shop-auth/shop-jwt-auth.guard';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { AddAddressDto } from './dto/add-address.dto';
import { UpdateAddressDto } from './dto/update-address.dto';
import { ShopCustomerDocument } from './schemas/shop-customer.schema';

function sanitizeCustomer(c: ShopCustomerDocument) {
  const obj: any = c.toObject ? c.toObject() : c;
  delete obj.emailCodeHash;
  delete obj.emailCodeExpiresAt;
  delete obj.emailCodeAttempts;
  return obj;
}

@ApiTags('shop')
@ApiBearerAuth('JWT-auth')
@Controller('shop/me')
@UseGuards(ShopJwtAuthGuard)
export class ShopMeController {
  constructor(private readonly service: ShopCustomersService) {}

  @Get()
  async getProfile(@Request() req: any) {
    const customer = await this.service.findById(req.user.customerId);
    if (!customer) throw new NotFoundException('Customer not found');
    return sanitizeCustomer(customer);
  }

  @Patch()
  async updateProfile(
    @Request() req: any,
    @Body() dto: UpdateProfileDto,
  ) {
    const customer = await this.service.updateProfile(
      req.user.customerId,
      dto,
    );
    return sanitizeCustomer(customer);
  }

  @Get('orders')
  getOrders(@Request() req: any) {
    return this.service.getOrders(req.user.customerId);
  }

  @Post('addresses')
  async addAddress(
    @Request() req: any,
    @Body() dto: AddAddressDto,
  ) {
    const customer = await this.service.addAddress(req.user.customerId, dto);
    return sanitizeCustomer(customer);
  }

  @Patch('addresses/:id')
  async updateAddress(
    @Request() req: any,
    @Param('id') id: string,
    @Body() dto: UpdateAddressDto,
  ) {
    const customer = await this.service.updateAddress(
      req.user.customerId,
      id,
      dto,
    );
    return sanitizeCustomer(customer);
  }

  @Delete('addresses/:id')
  async removeAddress(
    @Request() req: any,
    @Param('id') id: string,
  ) {
    const customer = await this.service.removeAddress(
      req.user.customerId,
      id,
    );
    return sanitizeCustomer(customer);
  }
}

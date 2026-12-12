import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ShopOrdersService } from './shop-orders.service';
import { UpdateOrderStatusDto } from './dto/update-status.dto';
import { RefundOrderDto } from './dto/refund-order.dto';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { Role, Roles } from '../../common/decorators/roles.decorator';

@ApiTags('shop-admin')
@ApiBearerAuth('JWT-auth')
@Controller('shop-admin/orders')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
export class ShopOrdersAdminController {
  constructor(private readonly service: ShopOrdersService) {}

  @Get()
  findAll(
    @Query('status') status?: string,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.service.findAllAdmin({
      status,
      search,
      page: page !== undefined ? Number(page) : undefined,
      limit: limit !== undefined ? Number(limit) : undefined,
    });
  }

  @Get(':orderNumber')
  findOne(@Param('orderNumber') orderNumber: string) {
    return this.service.findOneAdmin(orderNumber);
  }

  @Patch(':orderNumber/status')
  updateStatus(
    @Param('orderNumber') orderNumber: string,
    @Body() dto: UpdateOrderStatusDto,
  ) {
    return this.service.updateStatus(orderNumber, dto.status, dto.note);
  }

  /**
   * Admin-triggered refund. amount is optional — omit to refund the full
   * order total. Delegates to the active payment provider (mock or ACBA).
   */
  @Post(':orderNumber/refund')
  refund(
    @Param('orderNumber') orderNumber: string,
    @Body() dto: RefundOrderDto,
  ) {
    return this.service.processRefund(orderNumber, dto?.amount);
  }
}

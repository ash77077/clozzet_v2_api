import { Controller, Get, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ShopReportsService } from './shop-reports.service';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { Role, Roles } from '../../common/decorators/roles.decorator';

@ApiTags('shop-admin')
@ApiBearerAuth('JWT-auth')
@Controller('shop-admin/reports')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
export class ShopReportsController {
  constructor(private readonly service: ShopReportsService) {}

  @Get('summary')
  summary() {
    return this.service.getSummary();
  }

  @Get('orders-csv')
  async ordersCsv(@Res() res: Response): Promise<void> {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="orders-${new Date().toISOString().slice(0, 10)}.csv"`,
    );
    // UTF-8 BOM so Excel detects the encoding for Armenian/Cyrillic cells.
    res.write('﻿');
    for await (const chunk of this.service.streamOrdersCsv()) {
      res.write(chunk);
    }
    res.end();
  }
}

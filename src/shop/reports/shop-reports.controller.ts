import { Controller, Get, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ShopReportsService, ReportPeriod } from './shop-reports.service';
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
  summary(
    @Query('period') period?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    const p: ReportPeriod = (['day', 'week', 'month', 'custom'] as const).includes(period as any)
      ? (period as ReportPeriod)
      : 'month';
    return this.service.getSummary(p, from, to);
  }

  @Get('orders-csv')
  async ordersCsv(
    @Query('period') period?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Res() res?: Response,
  ): Promise<void> {
    const p: ReportPeriod | undefined = (['day', 'week', 'month', 'custom'] as const).includes(period as any)
      ? (period as ReportPeriod)
      : undefined;
    res!.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res!.setHeader('Content-Disposition', `attachment; filename="orders-${new Date().toISOString().slice(0, 10)}.csv"`);
    res!.write('﻿'); // UTF-8 BOM for Excel
    for await (const chunk of this.service.streamOrdersCsv(p, from, to)) {
      res!.write(chunk);
    }
    res!.end();
  }

  @Get('low-stock-csv')
  async lowStockCsv(@Res() res?: Response): Promise<void> {
    res!.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res!.setHeader('Content-Disposition', `attachment; filename="low-stock-${new Date().toISOString().slice(0, 10)}.csv"`);
    res!.write('﻿');
    for await (const chunk of this.service.streamLowStockCsv()) {
      res!.write(chunk);
    }
    res!.end();
  }
}

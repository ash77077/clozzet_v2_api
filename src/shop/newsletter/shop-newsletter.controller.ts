import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { Role, Roles } from '../../common/decorators/roles.decorator';
import { ShopNewsletterService } from './shop-newsletter.service';
import { SubscribeDto } from './dto/subscribe.dto';
import { CampaignDto, PreviewDto, TestSendDto } from './dto/campaign.dto';

// ─── Public ──────────────────────────────────────────────────────────────────

@ApiTags('shop-newsletter')
@Controller('shop/newsletter')
export class ShopNewsletterPublicController {
  constructor(private readonly service: ShopNewsletterService) {}

  @Post('subscribe')
  @HttpCode(200)
  subscribe(@Body() dto: SubscribeDto) {
    return this.service.subscribe(dto);
  }

  /**
   * Accepts the token from the query string (RFC 8058 one-click, sent by mail
   * apps as a form POST) or from a JSON body { token } (our unsubscribe page).
   * The body is read raw on purpose so the one-click form payload is not
   * rejected by the global whitelist validation.
   */
  @Post('unsubscribe')
  @HttpCode(200)
  unsubscribe(@Query('token') queryToken: string, @Req() req: { body?: { token?: unknown } }) {
    const bodyToken = typeof req.body?.token === 'string' ? req.body.token : '';
    return this.service.unsubscribe(String(queryToken || bodyToken || '').slice(0, 128));
  }
}

// ─── Admin ───────────────────────────────────────────────────────────────────

@ApiTags('shop-admin')
@ApiBearerAuth('JWT-auth')
@Controller('shop-admin/newsletter')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
export class ShopNewsletterAdminController {
  constructor(private readonly service: ShopNewsletterService) {}

  @Get('subscribers')
  listSubscribers(@Query('q') q?: string, @Query('status') status?: string) {
    return this.service.listSubscribers(q, status);
  }

  @Post('subscribers')
  addSubscriber(@Body() dto: SubscribeDto) {
    return this.service.addSubscriberByAdmin(dto.email, dto.lang ?? 'hy');
  }

  @Get('subscribers/export')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="subscribers.csv"')
  exportSubscribers() {
    return this.service.exportSubscribersCsv();
  }

  @Delete('subscribers/:id')
  removeSubscriber(@Param('id') id: string) {
    return this.service.removeSubscriber(id);
  }

  @Get('campaigns')
  listCampaigns() {
    return this.service.listCampaigns();
  }

  @Post('campaigns/preview')
  @HttpCode(200)
  preview(@Body() dto: PreviewDto) {
    return this.service.preview(dto);
  }

  @Get('campaigns/:id')
  getCampaign(@Param('id') id: string) {
    return this.service.getCampaign(id);
  }

  @Post('campaigns')
  createCampaign(@Body() dto: CampaignDto) {
    return this.service.createCampaign(dto);
  }

  @Patch('campaigns/:id')
  updateCampaign(@Param('id') id: string, @Body() dto: CampaignDto) {
    return this.service.updateCampaign(id, dto);
  }

  @Delete('campaigns/:id')
  deleteCampaign(@Param('id') id: string) {
    return this.service.deleteCampaign(id);
  }

  @Post('campaigns/:id/test')
  @HttpCode(200)
  sendTest(@Param('id') id: string, @Body() dto: TestSendDto) {
    return this.service.sendTest(id, dto.emails, dto.lang ?? 'all');
  }

  @Post('campaigns/:id/send')
  @HttpCode(200)
  sendToAll(@Param('id') id: string) {
    return this.service.sendToAll(id);
  }
}

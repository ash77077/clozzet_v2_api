import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ShopBannersService } from './shop-banners.service';
import { CreateBannerDto } from './dto/create-banner.dto';
import { UpdateBannerDto } from './dto/update-banner.dto';
import type { BannerPlacement } from './schemas/shop-banner.schema';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { Role, Roles } from '../../common/decorators/roles.decorator';

const SUPPORTED_LANGS = ['hy', 'en', 'ru'] as const;
function normalizeLang(lang?: string): string {
  return SUPPORTED_LANGS.includes(lang as any) ? (lang as string) : 'hy';
}

// -------- Public --------

@ApiTags('shop')
@Controller('shop/banners')
export class ShopBannersPublicController {
  constructor(private readonly service: ShopBannersService) {}

  @Get()
  @Header('Cache-Control', 'public, max-age=60')
  findAll(
    @Query('placement') placement?: BannerPlacement,
    @Query('lang') lang?: string,
  ) {
    return this.service.findPublic(placement, normalizeLang(lang));
  }
}

// -------- Admin --------

@ApiTags('shop-admin')
@ApiBearerAuth('JWT-auth')
@Controller('shop-admin/banners')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
export class ShopBannersAdminController {
  constructor(private readonly service: ShopBannersService) {}

  @Get()
  findAll() {
    return this.service.findAllAdmin();
  }

  @Post()
  create(@Body() dto: CreateBannerDto) {
    return this.service.create(dto);
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.service.findById(id);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() dto: UpdateBannerDto) {
    return this.service.update(id, dto);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.service.delete(id);
  }
}

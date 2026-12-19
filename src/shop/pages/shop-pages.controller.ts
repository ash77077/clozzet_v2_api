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
import { ShopPagesService } from './shop-pages.service';
import { CreatePageDto } from './dto/create-page.dto';
import { UpdatePageDto } from './dto/update-page.dto';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { Role, Roles } from '../../common/decorators/roles.decorator';

const SUPPORTED_LANGS = ['hy', 'en', 'ru'] as const;
function normalizeLang(lang?: string): string {
  return SUPPORTED_LANGS.includes(lang as any) ? (lang as string) : 'hy';
}

// -------- Public --------

@ApiTags('shop')
@Controller('shop/pages')
export class ShopPagesPublicController {
  constructor(private readonly service: ShopPagesService) {}

  @Get(':slug')
  @Header('Cache-Control', 'public, max-age=60')
  findBySlug(@Param('slug') slug: string, @Query('lang') lang?: string) {
    return this.service.findBySlugPublic(slug, normalizeLang(lang));
  }
}

// -------- Admin --------

@ApiTags('shop-admin')
@ApiBearerAuth('JWT-auth')
@Controller('shop-admin/pages')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
export class ShopPagesAdminController {
  constructor(private readonly service: ShopPagesService) {}

  @Get()
  findAll() {
    return this.service.findAllAdmin();
  }

  @Post()
  create(@Body() dto: CreatePageDto) {
    return this.service.create(dto);
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.service.findById(id);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() dto: UpdatePageDto) {
    return this.service.update(id, dto);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.service.delete(id);
  }
}

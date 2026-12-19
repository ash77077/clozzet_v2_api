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
import { ShopProductsService } from './shop-products.service';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { BulkStatusDto, BulkStockDto } from './dto/bulk.dto';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { Role, Roles } from '../../common/decorators/roles.decorator';

const SUPPORTED_LANGS = ['hy', 'en', 'ru'] as const;
function normalizeLang(lang?: string): string {
  return SUPPORTED_LANGS.includes(lang as any) ? (lang as string) : 'hy';
}

// -------- Public --------

@ApiTags('shop')
@Controller('shop/products')
export class ShopProductsPublicController {
  constructor(private readonly service: ShopProductsService) {}

  @Get()
  @Header('Cache-Control', 'public, max-age=60')
  findAll(
    @Query('lang') lang?: string,
    @Query('category') category?: string,
    @Query('size') size?: string,
    @Query('color') color?: string,
    @Query('availability') availability?: 'in_stock' | 'made_to_order' | 'sold_out',
    @Query('minPrice') minPrice?: string,
    @Query('maxPrice') maxPrice?: string,
    @Query('sort') sort?: 'newest' | 'price_asc' | 'price_desc',
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('isNew') isNew?: string,
  ) {
    return this.service.findPublic({
      lang: normalizeLang(lang),
      category,
      size,
      color,
      availability,
      minPrice: minPrice !== undefined ? Number(minPrice) : undefined,
      maxPrice: maxPrice !== undefined ? Number(maxPrice) : undefined,
      sort,
      page: page !== undefined ? Number(page) : undefined,
      limit: limit !== undefined ? Number(limit) : undefined,
      search,
      isNew: isNew === 'true' ? true : undefined,
    });
  }

  @Get(':slug')
  @Header('Cache-Control', 'public, max-age=60')
  findBySlug(@Param('slug') slug: string, @Query('lang') lang?: string) {
    return this.service.findBySlugPublic(slug, normalizeLang(lang));
  }
}

// -------- Admin --------

@ApiTags('shop-admin')
@ApiBearerAuth('JWT-auth')
@Controller('shop-admin/products')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
export class ShopProductsAdminController {
  constructor(private readonly service: ShopProductsService) {}

  @Get()
  findAll(
    @Query('search') search?: string,
    @Query('status') status?: string,
    @Query('category') category?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.service.findAllAdmin({
      search,
      status,
      category,
      page: page !== undefined ? Number(page) : undefined,
      limit: limit !== undefined ? Number(limit) : undefined,
    });
  }

  @Post()
  create(@Body() dto: CreateProductDto) {
    return this.service.create(dto);
  }

  @Post(':id/duplicate')
  duplicate(@Param('id') id: string) {
    return this.service.duplicate(id);
  }

  @Patch('bulk-status')
  bulkStatus(@Body() dto: BulkStatusDto) {
    return this.service.bulkUpdateStatus(dto.ids, dto.status);
  }

  @Patch('bulk-stock')
  bulkStock(@Body() dto: BulkStockDto) {
    return this.service.bulkUpdateStock(dto.updates);
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.service.findById(id);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() dto: UpdateProductDto) {
    return this.service.update(id, dto);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.service.delete(id);
  }
}

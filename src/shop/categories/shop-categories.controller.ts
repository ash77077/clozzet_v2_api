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
import { ShopCategoriesService } from './shop-categories.service';
import { CreateCategoryDto } from './dto/create-category.dto';
import { UpdateCategoryDto } from './dto/update-category.dto';
import { ReorderCategoriesDto } from './dto/reorder-categories.dto';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { Role, Roles } from '../../common/decorators/roles.decorator';

const SUPPORTED_LANGS = ['hy', 'en', 'ru'] as const;
function normalizeLang(lang?: string): string {
  return SUPPORTED_LANGS.includes(lang as any) ? (lang as string) : 'hy';
}

// -------- Public --------

@ApiTags('shop')
@Controller('shop/categories')
export class ShopCategoriesPublicController {
  constructor(private readonly service: ShopCategoriesService) {}

  @Get()
  @Header('Cache-Control', 'public, max-age=60')
  findAll(@Query('lang') lang?: string) {
    return this.service.findAllPublic(normalizeLang(lang));
  }
}

// -------- Admin --------

@ApiTags('shop-admin')
@ApiBearerAuth('JWT-auth')
@Controller('shop-admin/categories')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
export class ShopCategoriesAdminController {
  constructor(private readonly service: ShopCategoriesService) {}

  @Get()
  findAll() {
    return this.service.findAllAdmin();
  }

  @Post()
  create(@Body() dto: CreateCategoryDto) {
    return this.service.create(dto);
  }

  @Patch('reorder')
  reorder(@Body() dto: ReorderCategoriesDto) {
    return this.service.reorder(dto.ids);
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.service.findById(id);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() dto: UpdateCategoryDto) {
    return this.service.update(id, dto);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.service.delete(id);
  }
}

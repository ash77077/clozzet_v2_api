import { Body, Controller, Get, Header, Patch, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ShopSettingsService } from './shop-settings.service';
import { UpdateShopSettingsDto } from './dto/update-settings.dto';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { Role, Roles } from '../../common/decorators/roles.decorator';

// -------- Public --------

@ApiTags('shop')
@Controller('shop/settings')
export class ShopSettingsPublicController {
  constructor(private readonly service: ShopSettingsService) {}

  @Get('public')
  @Header('Cache-Control', 'public, max-age=60')
  getPublic() {
    return this.service.getPublicSettings();
  }
}

// -------- Admin --------

@ApiTags('shop-admin')
@ApiBearerAuth('JWT-auth')
@Controller('shop-admin/settings')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
export class ShopSettingsAdminController {
  constructor(private readonly service: ShopSettingsService) {}

  @Get()
  get() {
    return this.service.getSettings();
  }

  @Patch()
  update(@Body() dto: UpdateShopSettingsDto) {
    return this.service.updateSettings(dto);
  }
}

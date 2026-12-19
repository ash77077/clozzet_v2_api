import {
  IsArray,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { LocalizedStringDto } from '../../categories/dto/create-category.dto';

export class DeliveryPricesDto {
  @IsNumber()
  @Min(0)
  courier_yerevan: number;

  @IsNumber()
  @Min(0)
  haypost: number;
}

export class NotificationsDto {
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  emails?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  telegramChatIds?: string[];
}

export class UpdateShopSettingsDto {
  @IsOptional()
  @ValidateNested()
  @Type(() => DeliveryPricesDto)
  deliveryPrices?: DeliveryPricesDto;

  @IsOptional()
  @IsNumber()
  @Min(0)
  freeDeliveryThreshold?: number;

  @IsOptional()
  @ValidateNested()
  @Type(() => LocalizedStringDto)
  pickupAddress?: LocalizedStringDto;

  @IsOptional()
  @IsInt()
  @Min(0)
  defaultMadeToOrderDays?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  lowStockThreshold?: number;

  @IsOptional()
  @ValidateNested()
  @Type(() => NotificationsDto)
  notifications?: NotificationsDto;

  @IsOptional()
  @IsString()
  orderNumberPrefix?: string;
}

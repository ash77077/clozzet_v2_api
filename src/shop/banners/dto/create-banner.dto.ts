import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { LocalizedStringDto, ShopImageDto } from '../../categories/dto/create-category.dto';

export class CreateBannerDto {
  @IsEnum(['home_hero', 'home_story', 'announcement'])
  placement: 'home_hero' | 'home_story' | 'announcement';

  @ValidateNested()
  @Type(() => LocalizedStringDto)
  title: LocalizedStringDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => LocalizedStringDto)
  text?: LocalizedStringDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => LocalizedStringDto)
  ctaLabel?: LocalizedStringDto;

  @IsOptional()
  @IsString()
  ctaUrl?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => ShopImageDto)
  image?: ShopImageDto;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;
}

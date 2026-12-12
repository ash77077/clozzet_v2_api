import {
  ArrayNotEmpty,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export class CartLineDto {
  @IsString()
  sku: string;

  @IsInt()
  @Min(1)
  quantity: number;
}

export class CartQuoteDto {
  @IsArray()
  @ArrayNotEmpty()
  @ValidateNested({ each: true })
  @Type(() => CartLineDto)
  lines: CartLineDto[];

  @IsOptional()
  @IsString()
  promoCode?: string;

  @IsIn(['courier_yerevan', 'haypost', 'pickup'])
  deliveryMethod: 'courier_yerevan' | 'haypost' | 'pickup';

  @IsString()
  lang: string;
}

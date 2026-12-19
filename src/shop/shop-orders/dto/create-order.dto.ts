import {
  ArrayNotEmpty,
  IsArray,
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { CartLineDto } from './cart-quote.dto';

export class ContactDto {
  @IsString()
  @MinLength(1)
  firstName: string;

  @IsString()
  @MinLength(1)
  lastName: string;

  // Armenian numbers: +374XXXXXXXX (8 digits)
  @Matches(/^\+374\d{8}$/, { message: 'Invalid Armenian phone' })
  phone: string;

  @IsEmail()
  email: string;
}

export class DeliveryDto {
  @IsIn(['courier_yerevan', 'haypost', 'pickup'])
  method: 'courier_yerevan' | 'haypost' | 'pickup';

  @IsOptional()
  @IsString()
  region?: string;

  @IsOptional()
  @IsString()
  address?: string;

  @IsOptional()
  @IsString()
  city?: string;
}

export class CreateOrderDto {
  @IsArray()
  @ArrayNotEmpty()
  @ValidateNested({ each: true })
  @Type(() => CartLineDto)
  lines: CartLineDto[];

  @ValidateNested()
  @Type(() => ContactDto)
  contact: ContactDto;

  @ValidateNested()
  @Type(() => DeliveryDto)
  delivery: DeliveryDto;

  @IsOptional()
  @IsString()
  promoCode?: string;

  @IsString()
  lang: string;
}

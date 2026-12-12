import { IsBoolean, IsOptional, IsString } from 'class-validator';

export class AddAddressDto {
  @IsOptional()
  @IsString()
  region?: string;

  @IsOptional()
  @IsString()
  city?: string;

  @IsOptional()
  @IsString()
  street?: string;

  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;
}

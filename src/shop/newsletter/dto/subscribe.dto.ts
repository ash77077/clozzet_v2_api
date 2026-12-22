import { IsEmail, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

export class SubscribeDto {
  @IsEmail()
  @MaxLength(254)
  email: string;

  @IsOptional()
  @IsIn(['hy', 'en', 'ru'])
  lang?: 'hy' | 'en' | 'ru';

  @IsOptional()
  @IsString()
  @MaxLength(32)
  source?: string;
}

export class UnsubscribeDto {
  @IsString()
  @MaxLength(128)
  token: string;
}

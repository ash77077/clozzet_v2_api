import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEmail,
  IsIn,
  IsMongoId,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';

export class LocalizedTextDto {
  @IsString()
  @MaxLength(2000)
  hy: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  en?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  ru?: string;
}

export class CampaignDto {
  @ValidateNested()
  @Type(() => LocalizedTextDto)
  subject: LocalizedTextDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => LocalizedTextDto)
  heading?: LocalizedTextDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => LocalizedTextDto)
  intro?: LocalizedTextDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => LocalizedTextDto)
  ctaLabel?: LocalizedTextDto;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(12)
  @IsMongoId({ each: true })
  productIds?: string[];
}

export class PreviewDto extends CampaignDto {
  @IsOptional()
  @IsIn(['hy', 'en', 'ru'])
  lang?: 'hy' | 'en' | 'ru';
}

export class TestSendDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10)
  @IsEmail({}, { each: true })
  emails: string[];

  @IsOptional()
  @IsIn(['hy', 'en', 'ru', 'all'])
  lang?: 'hy' | 'en' | 'ru' | 'all';
}

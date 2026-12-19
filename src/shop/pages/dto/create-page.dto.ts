import { IsBoolean, IsOptional, IsString, Matches, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { LocalizedStringDto } from '../../categories/dto/create-category.dto';

export class CreatePageDto {
  @IsString()
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, {
    message: 'slug must be lowercase alphanumeric, hyphen-separated',
  })
  slug: string;

  @ValidateNested()
  @Type(() => LocalizedStringDto)
  title: LocalizedStringDto;

  @ValidateNested()
  @Type(() => LocalizedStringDto)
  body: LocalizedStringDto;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

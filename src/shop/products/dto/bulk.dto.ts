import {
  ArrayNotEmpty,
  IsArray,
  IsEnum,
  IsInt,
  IsMongoId,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export class BulkStatusDto {
  @IsArray()
  @ArrayNotEmpty()
  @IsMongoId({ each: true })
  ids: string[];

  @IsEnum(['draft', 'active', 'hidden'])
  status: 'draft' | 'active' | 'hidden';
}

export class StockUpdateItemDto {
  @IsString()
  sku: string;

  @IsInt()
  @Min(0)
  stock: number;
}

export class BulkStockDto {
  @IsArray()
  @ArrayNotEmpty()
  @ValidateNested({ each: true })
  @Type(() => StockUpdateItemDto)
  updates: StockUpdateItemDto[];
}

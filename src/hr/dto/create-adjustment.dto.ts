import { IsString, IsNotEmpty, IsNumber, Min, IsEnum, IsOptional, Matches } from 'class-validator';

export class CreateAdjustmentDto {
  @IsString() @IsNotEmpty() employeeId: string;
  @IsEnum(['advance', 'bonus', 'fine']) type: 'advance' | 'bonus' | 'fine';
  @IsNumber() @Min(1) amount: number;

  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'date must be YYYY-MM-DD' })
  date: string;

  @IsNumber() @Min(1) @IsOptional() installments?: number;
  @IsString() @IsOptional() note?: string;
}

import { IsNumber, Min, Max } from 'class-validator';

export class MarkPaidDto {
  @IsNumber() @Min(2020) year: number;
  @IsNumber() @Min(1) @Max(12) month: number;
  @IsNumber() half: 1 | 2;
}

import {
  IsString, IsNotEmpty, IsOptional, IsNumber, Min, IsEnum,
  IsBoolean, Matches, Length,
} from 'class-validator';
import { HrDepartment, HrPayType, HrSplitMode } from '../schemas/hr-employee.schema';

export class CreateHrEmployeeDto {
  @IsString() @IsNotEmpty() firstName: string;
  @IsString() @IsNotEmpty() lastName: string;
  @IsString() @IsOptional() phone?: string;

  @IsEnum(HrDepartment) department: HrDepartment;
  @IsString() @IsOptional() position?: string;

  @IsString() @IsNotEmpty()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'startDate must be YYYY-MM-DD' })
  startDate: string;

  @IsString() @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'endDate must be YYYY-MM-DD' })
  endDate?: string;

  @IsEnum(HrPayType) payType: HrPayType;
  @IsNumber() @Min(0) rate: number;
  @IsBoolean() @IsOptional() deductAbsences?: boolean;

  @IsEnum(HrSplitMode) @IsOptional() splitMode?: HrSplitMode;
  @IsNumber() @Min(0) @IsOptional() cashPercent?: number;
  @IsNumber() @Min(0) @IsOptional() bankPercent?: number;
  @IsNumber() @Min(0) @IsOptional() fixedBankAmount?: number;

  @IsString() @IsOptional() bankAccount?: string;
  @IsString() @IsOptional() passportNumber?: string;

  @IsString() @IsOptional()
  @Matches(/^\d{10}$/, { message: 'ՀԾՀ must be exactly 10 digits' })
  psn?: string;

  @IsString() @IsOptional()
  @Length(8, 8, { message: 'TIN must be exactly 8 digits' })
  @Matches(/^\d{8}$/, { message: 'TIN must be 8 digits' })
  tin?: string;

  @IsBoolean() @IsOptional() fundedPensionApplies?: boolean;
  @IsString() @IsOptional() notes?: string;
}

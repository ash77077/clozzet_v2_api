import { IsString, IsNotEmpty, IsOptional, IsEnum, IsArray, ValidateNested, Matches } from 'class-validator';
import { Type } from 'class-transformer';

export class AttendanceEntryDto {
  @IsString() @IsNotEmpty() employeeId: string;

  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'date must be YYYY-MM-DD' })
  date: string;

  @IsEnum(['present', 'half_day', 'absent']) status: 'present' | 'half_day' | 'absent';
  @IsString() @IsOptional() inTime?: string;
  @IsString() @IsOptional() outTime?: string;
  @IsString() @IsOptional() note?: string;
}

export class BulkAttendanceDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => AttendanceEntryDto)
  records: AttendanceEntryDto[];
}

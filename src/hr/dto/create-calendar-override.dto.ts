import { IsString, IsNotEmpty, IsEnum, IsArray, IsOptional, Matches } from 'class-validator';

export class CreateCalendarOverrideDto {
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'date must be YYYY-MM-DD' })
  date: string;

  @IsEnum(['working_day', 'day_off']) type: 'working_day' | 'day_off';

  @IsArray() @IsOptional()
  employeeIds?: string[]; // empty array = whole team

  @IsString() @IsOptional() note?: string;
}

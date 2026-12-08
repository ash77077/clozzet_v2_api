import { IsString, IsEmail, IsOptional, IsISO8601, IsArray, ValidateNested, ValidateIf } from 'class-validator';
import { Type } from 'class-transformer';
import { ContactPersonDto } from './create-customer.dto';

export class UpdateCustomerDto {
  @IsString()
  @IsOptional()
  companyName?: string;

  @IsString()
  @IsOptional()
  contactPerson?: string;

  @IsString()
  @IsOptional()
  phone?: string;

  @ValidateIf((o) => o.email !== '' && o.email !== null && o.email !== undefined)
  @IsEmail()
  @IsOptional()
  email?: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ContactPersonDto)
  @IsOptional()
  contacts?: ContactPersonDto[];

  // status is computed — not accepted from client

  @IsString()
  @IsOptional()
  address?: string;

  @IsString()
  @IsOptional()
  website?: string;

  @IsString()
  @IsOptional()
  linkedinPage?: string;

  @IsString()
  @IsOptional()
  industry?: string;

  @IsString()
  @IsOptional()
  notes?: string;

  @IsString()
  @IsOptional()
  source?: string;

  @ValidateIf((o) => o.nextFollowUpAt !== null && o.nextFollowUpAt !== undefined)
  @IsISO8601({ strict: true })
  @IsOptional()
  nextFollowUpAt?: string | null;

  @ValidateIf((o) => o.lastContactedAt !== null && o.lastContactedAt !== undefined)
  @IsISO8601({ strict: true })
  @IsOptional()
  lastContactedAt?: string | null;

  @ValidateIf((o) => o.scheduledMeetingAt !== null && o.scheduledMeetingAt !== undefined)
  @IsISO8601({ strict: true })
  @IsOptional()
  scheduledMeetingAt?: string | null;
}

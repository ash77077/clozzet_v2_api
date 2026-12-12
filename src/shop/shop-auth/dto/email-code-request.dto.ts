import { IsEmail, IsOptional, IsString } from 'class-validator';

export class EmailCodeRequestDto {
  @IsEmail()
  email: string;

  @IsOptional()
  @IsString()
  lang?: string;
}

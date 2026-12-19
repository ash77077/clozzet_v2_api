import { IsEmail, IsString } from 'class-validator';

export class EmailCodeVerifyDto {
  @IsEmail()
  email: string;

  @IsString()
  code: string;
}

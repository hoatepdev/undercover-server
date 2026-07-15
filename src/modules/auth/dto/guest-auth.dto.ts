import { IsOptional, IsString, MaxLength } from 'class-validator';

export class GuestAuthDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  displayName?: string;
}

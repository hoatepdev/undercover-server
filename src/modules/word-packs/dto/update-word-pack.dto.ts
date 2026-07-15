import { IsString, IsOptional, IsNotEmpty, MaxLength, Matches } from 'class-validator';
import { PartialType } from '@nestjs/mapped-types';
import { CreateWordPackDto } from './create-word-pack.dto';

export class UpdateWordPackDto extends PartialType(CreateWordPackDto) {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsString()
  @Matches(/^(vi|en|es|fr|de|ja|ko|zh)$/)
  language?: string;
}

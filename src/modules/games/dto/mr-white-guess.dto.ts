import { IsString, IsNotEmpty, MinLength, MaxLength } from 'class-validator';

export class MrWhiteGuessDto {
  @IsString()
  @IsNotEmpty()
  @MinLength(1)
  @MaxLength(100)
  guess!: string;
}

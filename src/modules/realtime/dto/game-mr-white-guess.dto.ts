import { IsString, IsNotEmpty, IsUUID, MinLength, MaxLength } from 'class-validator';

export class GameMrWhiteGuessDto {
  @IsString()
  @IsNotEmpty()
  @IsUUID('4')
  gameId!: string;

  @IsString()
  @IsNotEmpty()
  @MinLength(1)
  @MaxLength(100)
  guess!: string;
}

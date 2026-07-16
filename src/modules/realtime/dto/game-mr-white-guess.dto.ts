import { IsString, IsNotEmpty, MinLength, MaxLength } from 'class-validator';
import { IsPrismaId } from '@/common/validators/is-prisma-id.decorator';

export class GameMrWhiteGuessDto {
  @IsString()
  @IsNotEmpty()
  @IsPrismaId()
  gameId!: string;

  @IsString()
  @IsNotEmpty()
  @MinLength(1)
  @MaxLength(100)
  guess!: string;
}

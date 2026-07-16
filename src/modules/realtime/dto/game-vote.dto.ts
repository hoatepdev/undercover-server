import { IsString, IsNotEmpty } from 'class-validator';
import { IsPrismaId } from '@/common/validators/is-prisma-id.decorator';

export class GameVoteDto {
  @IsString()
  @IsNotEmpty()
  @IsPrismaId()
  gameId!: string;

  @IsString()
  @IsNotEmpty()
  @IsPrismaId()
  targetPlayerId!: string;
}

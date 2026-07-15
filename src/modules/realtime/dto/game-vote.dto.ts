import { IsString, IsNotEmpty, IsUUID } from 'class-validator';

export class GameVoteDto {
  @IsString()
  @IsNotEmpty()
  @IsUUID('4')
  gameId!: string;

  @IsString()
  @IsNotEmpty()
  @IsUUID('4')
  targetPlayerId!: string;
}

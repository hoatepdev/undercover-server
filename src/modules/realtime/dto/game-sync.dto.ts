import { IsString, IsOptional, IsUUID } from 'class-validator';

export class GameSyncDto {
  @IsOptional()
  @IsString()
  roomCode?: string;

  @IsOptional()
  @IsString()
  @IsUUID('4')
  gameId?: string;
}

import { IsString, IsNotEmpty, IsUUID } from 'class-validator';

export class RoomKickPlayerDto {
  @IsString()
  @IsNotEmpty()
  roomCode!: string;

  @IsString()
  @IsNotEmpty()
  @IsUUID('4')
  targetPlayerId!: string;
}

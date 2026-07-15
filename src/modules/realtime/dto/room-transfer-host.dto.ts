import { IsString, IsNotEmpty, IsUUID } from 'class-validator';

export class RoomTransferHostDto {
  @IsString()
  @IsNotEmpty()
  roomCode!: string;

  @IsString()
  @IsNotEmpty()
  @IsUUID('4')
  targetPlayerId!: string;
}

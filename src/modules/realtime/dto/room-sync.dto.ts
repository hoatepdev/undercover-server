import { IsString, IsNotEmpty } from 'class-validator';

export class RoomSyncDto {
  @IsString()
  @IsNotEmpty()
  roomCode!: string;
}

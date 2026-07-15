import { IsString, IsNotEmpty, IsBoolean } from 'class-validator';

export class RoomReadyDto {
  @IsString()
  @IsNotEmpty()
  roomCode!: string;

  @IsBoolean()
  ready!: boolean;
}

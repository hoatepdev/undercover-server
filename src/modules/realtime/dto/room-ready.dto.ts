import { IsString, IsBoolean } from 'class-validator';
import { IsRoomCode, NormalizeRoomCode } from '@/common/validators/is-room-code.decorator';

export class RoomReadyDto {
  @NormalizeRoomCode()
  @IsString()
  @IsRoomCode()
  roomCode!: string;

  @IsBoolean()
  ready!: boolean;
}

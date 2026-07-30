import { IsString } from 'class-validator';
import { IsRoomCode, NormalizeRoomCode } from '@/common/validators/is-room-code.decorator';

export class RoomLeaveDto {
  @NormalizeRoomCode()
  @IsString()
  @IsRoomCode()
  roomCode!: string;
}

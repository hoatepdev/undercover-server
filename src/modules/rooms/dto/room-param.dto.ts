import { IsString } from 'class-validator';
import { IsRoomCode, NormalizeRoomCode } from '@/common/validators/is-room-code.decorator';

export class RoomCodeParamDto {
  @NormalizeRoomCode()
  @IsString()
  @IsRoomCode()
  code!: string;
}

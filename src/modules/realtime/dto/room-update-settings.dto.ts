import { Type } from 'class-transformer';
import { IsString, ValidateNested } from 'class-validator';
import { IsRoomCode, NormalizeRoomCode } from '@/common/validators/is-room-code.decorator';
import { UpdateRoomSettingsDto } from '@/modules/rooms/dto/update-room-settings.dto';

export class RoomUpdateSettingsDto {
  @NormalizeRoomCode()
  @IsString()
  @IsRoomCode()
  roomCode!: string;

  @ValidateNested()
  @Type(() => UpdateRoomSettingsDto)
  settings!: UpdateRoomSettingsDto;
}

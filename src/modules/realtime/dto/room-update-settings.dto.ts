import { Type } from 'class-transformer';
import { IsNotEmpty, IsString, ValidateNested } from 'class-validator';
import { UpdateRoomSettingsDto } from '@/modules/rooms/dto/update-room-settings.dto';

export class RoomUpdateSettingsDto {
  @IsString()
  @IsNotEmpty()
  roomCode!: string;

  @ValidateNested()
  @Type(() => UpdateRoomSettingsDto)
  settings!: UpdateRoomSettingsDto;
}

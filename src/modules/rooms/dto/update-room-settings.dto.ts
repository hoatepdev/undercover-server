import { PartialType } from '@nestjs/swagger';
import { RoomSettingsDto } from './create-room.dto';

export class UpdateRoomSettingsDto extends PartialType(RoomSettingsDto) {}

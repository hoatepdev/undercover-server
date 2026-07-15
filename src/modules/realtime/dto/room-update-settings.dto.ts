import { IsString, IsNotEmpty, IsObject, validate } from 'class-validator';
import { Transform } from 'class-transformer';

export class RoomUpdateSettingsDto {
  @IsString()
  @IsNotEmpty()
  roomCode!: string;

  @IsObject()
  @Transform(({ value }) => {
    if (typeof value !== 'object' || value === null) {
      return undefined;
    }
    return value;
  })
  settings!: Record<string, unknown>;
}

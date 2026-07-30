import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { IsRoomCode, NormalizeRoomCode } from '@/common/validators/is-room-code.decorator';

export class JoinRoomDto {
  @NormalizeRoomCode()
  @IsString()
  @IsRoomCode()
  code!: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  playerName!: string;
}

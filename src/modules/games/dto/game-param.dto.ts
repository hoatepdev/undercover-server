import { IsString } from 'class-validator';
import { IsPrismaId } from '@/common/validators/is-prisma-id.decorator';
import { IsRoomCode, NormalizeRoomCode } from '@/common/validators/is-room-code.decorator';

export class GameIdParamDto {
  @IsString()
  @IsPrismaId()
  id!: string;
}

export class StartGameParamDto {
  @NormalizeRoomCode()
  @IsString()
  @IsRoomCode()
  roomCode!: string;
}

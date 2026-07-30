import { IsString, IsNotEmpty } from 'class-validator';
import { IsPrismaId } from '@/common/validators/is-prisma-id.decorator';
import { IsRoomCode, NormalizeRoomCode } from '@/common/validators/is-room-code.decorator';

export class RoomTransferHostDto {
  @NormalizeRoomCode()
  @IsString()
  @IsRoomCode()
  roomCode!: string;

  @IsString()
  @IsNotEmpty()
  @IsPrismaId()
  targetPlayerId!: string;
}

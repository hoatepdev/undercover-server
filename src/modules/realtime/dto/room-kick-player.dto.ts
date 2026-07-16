import { IsString, IsNotEmpty } from 'class-validator';
import { IsPrismaId } from '@/common/validators/is-prisma-id.decorator';

export class RoomKickPlayerDto {
  @IsString()
  @IsNotEmpty()
  roomCode!: string;

  @IsString()
  @IsNotEmpty()
  @IsPrismaId()
  targetPlayerId!: string;
}

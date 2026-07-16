import { IsString, IsNotEmpty } from 'class-validator';
import { IsPrismaId } from '@/common/validators/is-prisma-id.decorator';

export class RoomTransferHostDto {
  @IsString()
  @IsNotEmpty()
  roomCode!: string;

  @IsString()
  @IsNotEmpty()
  @IsPrismaId()
  targetPlayerId!: string;
}

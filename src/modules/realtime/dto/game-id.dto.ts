import { IsString, IsNotEmpty } from 'class-validator';
import { IsPrismaId } from '@/common/validators/is-prisma-id.decorator';

export class GameIdDto {
  @IsString()
  @IsNotEmpty()
  @IsPrismaId()
  gameId!: string;
}

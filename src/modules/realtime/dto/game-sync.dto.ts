import {
  IsOptional,
  IsString,
  Validate,
  ValidationArguments,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';
import { IsPrismaId } from '@/common/validators/is-prisma-id.decorator';
import { IsRoomCode, NormalizeRoomCode } from '@/common/validators/is-room-code.decorator';

@ValidatorConstraint({ name: 'hasGameSyncTarget', async: false })
class HasGameSyncTarget implements ValidatorConstraintInterface {
  validate(_: unknown, args?: ValidationArguments): boolean {
    const dto = args?.object as GameSyncDto | undefined;
    return Boolean(dto?.roomCode || dto?.gameId);
  }

  defaultMessage(): string {
    return 'roomCode or gameId is required.';
  }
}

export class GameSyncDto {
  @IsOptional()
  @NormalizeRoomCode()
  @IsString()
  @IsRoomCode()
  roomCode?: string;

  @IsOptional()
  @IsString()
  @IsPrismaId()
  gameId?: string;

  @Validate(HasGameSyncTarget)
  private readonly syncTarget?: never;
}

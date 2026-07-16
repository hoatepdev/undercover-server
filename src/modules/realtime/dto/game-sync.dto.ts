import {
  IsOptional,
  IsString,
  Matches,
  Validate,
  ValidationArguments,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';
import { IsPrismaId } from '@/common/validators/is-prisma-id.decorator';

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
  @IsString()
  @Matches(/^[A-Z0-9]{6}$/)
  roomCode?: string;

  @IsOptional()
  @IsString()
  @IsPrismaId()
  gameId?: string;

  @Validate(HasGameSyncTarget)
  private readonly syncTarget?: never;
}

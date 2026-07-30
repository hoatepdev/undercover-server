import { Transform } from 'class-transformer';
import { Matches, type ValidationOptions } from 'class-validator';

export const ROOM_CODE_REGEX = /^[A-Z0-9]{6}$/;

export function normalizeRoomCodeValue(value: unknown): unknown {
  return typeof value === 'string' ? value.trim().toUpperCase() : value;
}

export function NormalizeRoomCode(): PropertyDecorator {
  return Transform(({ value }) => normalizeRoomCodeValue(value));
}

export function IsRoomCode(validationOptions?: ValidationOptions): PropertyDecorator {
  return Matches(ROOM_CODE_REGEX, {
    message: '$property must be a six-character room code',
    ...validationOptions,
  });
}

import { Matches, type ValidationOptions } from 'class-validator';

export const PRISMA_CUID_REGEX = /^c[a-z0-9]{20,}$/i;

export function IsPrismaId(validationOptions?: ValidationOptions): PropertyDecorator {
  return Matches(PRISMA_CUID_REGEX, {
    message: '$property must be a Prisma CUID',
    ...validationOptions,
  });
}

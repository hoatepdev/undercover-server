import { Injectable } from '@nestjs/common';
import { Role } from '@/common/enums';

export interface RoleAssignmentInput {
  playerIds: string[];
  civilianCount: number;
  undercoverCount: number;
  hasMrWhite: boolean;
}

export interface AssignedRole {
  playerId: string;
  role: Role;
}

@Injectable()
export class RoleAssignmentService {
  assignRoles(input: RoleAssignmentInput): AssignedRole[] {
    const expected = input.civilianCount + input.undercoverCount + (input.hasMrWhite ? 1 : 0);
    if (expected !== input.playerIds.length) {
      throw new Error('Role counts must match player count.');
    }
    const roles: Role[] = [
      ...Array.from({ length: input.civilianCount }, () => Role.CIVILIAN),
      ...Array.from({ length: input.undercoverCount }, () => Role.UNDERCOVER),
      ...(input.hasMrWhite ? [Role.MR_WHITE] : []),
    ];
    return this.shuffle(input.playerIds).map((playerId, index) => ({ playerId, role: roles[index] }));
  }

  private shuffle(values: string[]): string[] {
    return values
      .map((value) => ({ value, sort: Math.random() }))
      .sort((left, right) => left.sort - right.sort)
      .map(({ value }) => value);
  }
}

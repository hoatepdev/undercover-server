import { Injectable } from '@nestjs/common';
import { RoomState } from '@/common/enums';

const allowedTransitions: Record<RoomState, RoomState[]> = {
  [RoomState.WAITING]: [RoomState.CONFIGURING, RoomState.REVEALING_ROLES, RoomState.CANCELLED],
  [RoomState.CONFIGURING]: [RoomState.WAITING, RoomState.REVEALING_ROLES, RoomState.CANCELLED],
  [RoomState.REVEALING_ROLES]: [RoomState.DISCUSSING, RoomState.CANCELLED],
  [RoomState.DISCUSSING]: [RoomState.VOTING, RoomState.CANCELLED],
  [RoomState.VOTING]: [RoomState.VOTE_RESULT, RoomState.CANCELLED],
  [RoomState.VOTE_RESULT]: [RoomState.MR_WHITE_GUESS, RoomState.ROUND_END, RoomState.GAME_OVER, RoomState.CANCELLED],
  [RoomState.MR_WHITE_GUESS]: [RoomState.GAME_OVER, RoomState.ROUND_END, RoomState.CANCELLED],
  [RoomState.ROUND_END]: [RoomState.DISCUSSING, RoomState.VOTING, RoomState.GAME_OVER, RoomState.CANCELLED],
  [RoomState.GAME_OVER]: [],
  [RoomState.CANCELLED]: [],
};

@Injectable()
export class StateTransitionService {
  canTransition(from: RoomState, to: RoomState): boolean {
    return allowedTransitions[from].includes(to);
  }

  assertTransition(from: RoomState, to: RoomState): void {
    if (!this.canTransition(from, to)) {
      throw new Error(`Invalid room state transition from ${from} to ${to}.`);
    }
  }
}

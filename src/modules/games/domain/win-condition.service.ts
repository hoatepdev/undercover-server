import { Injectable } from '@nestjs/common';
import { Role, Winner } from '@/common/enums';

export interface AliveRoleState {
  role: Role;
  alive: boolean;
}

@Injectable()
export class WinConditionService {
  evaluate(players: AliveRoleState[], mrWhiteGuessedCorrectly = false): Winner | null {
    if (mrWhiteGuessedCorrectly) return Winner.MR_WHITE;
    const alive = players.filter((player) => player.alive);
    const civilians = alive.filter((player) => player.role === Role.CIVILIAN).length;
    const undercovers = alive.filter((player) => player.role === Role.UNDERCOVER).length;
    const mrWhiteAlive = alive.some((player) => player.role === Role.MR_WHITE);
    if (undercovers > 0 && undercovers >= civilians) return Winner.UNDERCOVERS;
    if (undercovers === 0 && !mrWhiteAlive) return Winner.CIVILIANS;
    return null;
  }
}

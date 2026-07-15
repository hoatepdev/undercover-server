import { Injectable } from '@nestjs/common';

export interface VoteInput {
  voterPlayerId: string;
  targetPlayerId: string;
}

export interface VoteResolution {
  counts: Record<string, number>;
  tiedPlayerIds: string[];
  eliminatedPlayerId: string | null;
  isTie: boolean;
}

@Injectable()
export class VotingService {
  validateVote(vote: VoteInput, alivePlayerIds: string[], existingVoterIds: string[]): void {
    if (!alivePlayerIds.includes(vote.voterPlayerId)) throw new Error('Only alive players can vote.');
    if (!alivePlayerIds.includes(vote.targetPlayerId)) throw new Error('Target must be alive.');
    if (vote.voterPlayerId === vote.targetPlayerId) throw new Error('Players cannot vote for themselves.');
    if (existingVoterIds.includes(vote.voterPlayerId)) throw new Error('Player already voted.');
  }

  resolve(votes: VoteInput[]): VoteResolution {
    const counts = votes.reduce<Record<string, number>>((acc, vote) => {
      acc[vote.targetPlayerId] = (acc[vote.targetPlayerId] ?? 0) + 1;
      return acc;
    }, {});
    const maxVotes = Math.max(0, ...Object.values(counts));
    const tiedPlayerIds = Object.entries(counts)
      .filter(([, count]) => count === maxVotes)
      .map(([playerId]) => playerId);
    return {
      counts,
      tiedPlayerIds,
      eliminatedPlayerId: tiedPlayerIds.length === 1 ? tiedPlayerIds[0] : null,
      isTie: tiedPlayerIds.length > 1,
    };
  }
}

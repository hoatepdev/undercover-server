import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { AppError } from '@/common/app-error';
import { AppErrorCode, Role, RoomState, RoomStatus, TiePolicy, Winner } from '@/common/enums';
import { RoomsService } from '@/modules/rooms/rooms.service';
import type { GameSettings } from './domain/game-settings';
import { RoleAssignmentService } from './domain/role-assignment.service';
import { StateTransitionService } from './domain/state-transition.service';
import { VotingService } from './domain/voting.service';
import { WinConditionService } from './domain/win-condition.service';
import { MrWhiteService } from './domain/mr-white.service';

interface RoomPlayerRecord {
  id: string;
  guestSessionId: string;
  name: string;
  isReady: boolean;
}

interface GamePlayerRecord {
  id: string;
  playerId: string;
  role: Role | string;
  secretWord: string | null;
  alive: boolean;
  roleSeen: boolean;
  eliminatedRound: number | null;
}

interface VoteRecord {
  voterPlayerId: string;
  targetPlayerId: string;
  roundNumber: number;
}

interface PlayerTurnRecord {
  id: string;
  playerId: string;
  orderIndex: number;
  completedAt: Date | null;
}

interface WordPairRecord {
  id: string;
  civilianWord: string;
  undercoverWord: string;
}

interface VoteSummaryRecord {
  counts?: Record<string, number>;
  tiedPlayerIds?: string[];
  eliminatedPlayerId?: string | null;
  isTie?: boolean;
}

type PrismaClientLike = PrismaService | Prisma.TransactionClient;

@Injectable()
export class GamesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly roomsService: RoomsService,
    private readonly roles: RoleAssignmentService,
    private readonly voting: VotingService,
    private readonly win: WinConditionService,
    private readonly mrWhite: MrWhiteService,
    private readonly transitions: StateTransitionService = new StateTransitionService(),
  ) {}

  async startGame(roomCode: string, guestSessionId: string) {
    const normalizedRoomCode = this.normalizeRoomCode(roomCode);
    const game = await this.prisma.withAdvisoryTransactionLock(
      this.roomLockKey(normalizedRoomCode),
      async (tx) => {
        const room = await this.roomsService.requireHostRoom(normalizedRoomCode, guestSessionId, tx);
        const players = room.players as RoomPlayerRecord[];

        this.assertRoomReadyToStart(room);

        if (players.some((player) => !player.isReady)) {
          throw new AppError(
            AppErrorCode.PLAYER_NOT_READY,
            'Tất cả người chơi phải sẵn sàng.',
          );
        }

        const settings = room.settings as unknown as GameSettings;
        if (settings.tiePolicy === TiePolicy.HOST_DECIDES) {
          throw new AppError(
            AppErrorCode.INVALID_GAME_ACTION,
            'Chế độ host quyết định khi hòa chưa được hỗ trợ.',
          );
        }
        this.roomsService.validateStartSettings(settings, players.length);

        const activeGame = await tx.game.findFirst({
          where: {
            roomId: room.id,
            state: { notIn: [RoomState.GAME_OVER, RoomState.CANCELLED] },
          },
        });

        if (activeGame) {
          throw new AppError(AppErrorCode.ROOM_ALREADY_STARTED, 'Phòng đã có trận đang diễn ra.');
        }

        const pair = await this.pickWordPair(room.id, settings.wordPackId, settings.language, tx);
        const assignments = this.roles.assignRoles({
          playerIds: players.map((player) => player.id),
          civilianCount: settings.civilianCount,
          undercoverCount: settings.undercoverCount,
          hasMrWhite: settings.hasMrWhite,
        });

        const createdGame = await tx.game.create({
          data: {
            roomId: room.id,
            wordPairId: pair.id,
            state: RoomState.REVEALING_ROLES,
            civilianWord: pair.civilianWord,
            undercoverWord: pair.undercoverWord,
            players: {
              create: assignments.map((assignment) => ({
                playerId: assignment.playerId,
                role: assignment.role,
                secretWord:
                  assignment.role === Role.CIVILIAN
                    ? pair.civilianWord
                    : assignment.role === Role.UNDERCOVER
                      ? pair.undercoverWord
                      : null,
              })),
            },
            rounds: { create: { roundNumber: 1 } },
            events: {
              create: {
                type: 'GAME_STARTED',
                payload: { playerCount: players.length },
              },
            },
          },
          include: { players: true, rounds: true },
        });

        this.transitions.assertTransition(room.state as RoomState, RoomState.REVEALING_ROLES);
        await tx.room.update({
          where: { id: room.id },
          data: {
            status: RoomStatus.IN_GAME,
            state: RoomState.REVEALING_ROLES,
          },
        });

        await this.createTurns(createdGame.id, 1, tx);
        return createdGame;
      },
    );

    return this.getPublicGameSnapshot(game.id, guestSessionId);
  }

  async markRoleSeen(gameId: string, guestSessionId: string) {
    await this.prisma.withAdvisoryTransactionLock(this.gameLockKey(gameId), async (tx) => {
      const player = await this.findGamePlayer(gameId, guestSessionId, tx);
      const game = await tx.game.findUniqueOrThrow({ where: { id: gameId } });
      const actorState = await tx.gamePlayer.findUniqueOrThrow({ where: { id: player.gamePlayerId } });

      if (game.state !== RoomState.REVEALING_ROLES) {
        if (actorState.roleSeen) {
          return;
        }
        this.requireGameState(game, [RoomState.REVEALING_ROLES]);
      }

      await tx.gamePlayer.updateMany({
        where: { id: player.gamePlayerId, roleSeen: false },
        data: { roleSeen: true },
      });

      const unseenCount = await tx.gamePlayer.count({
        where: { gameId, roleSeen: false },
      });

      if (unseenCount === 0) {
        await this.transitionGameAndRoom(tx, {
          gameId,
          roomId: game.roomId,
          from: RoomState.REVEALING_ROLES,
          to: RoomState.DISCUSSING,
        });
      }
    });

    return this.getPublicGameSnapshot(gameId, guestSessionId);
  }

  async completeTurn(gameId: string, guestSessionId: string) {
    await this.prisma.withAdvisoryTransactionLock(this.gameLockKey(gameId), async (tx) => {
      const actor = await this.findGamePlayer(gameId, guestSessionId, tx);
      const game = await tx.game.findUniqueOrThrow({ where: { id: gameId } });
      this.requireGameState(game, [RoomState.DISCUSSING]);

      const actorState = await tx.gamePlayer.findUniqueOrThrow({
        where: { id: actor.gamePlayerId },
      });

      if (!actorState.alive) {
        throw new AppError(AppErrorCode.NOT_PLAYER_TURN, 'Người chơi đã bị loại không còn lượt.');
      }

      const currentTurn = (await tx.playerTurn.findFirst({
        where: { round: { gameId, roundNumber: game.roundNumber }, completedAt: null },
        orderBy: { orderIndex: 'asc' },
      })) as PlayerTurnRecord | null;

      if (!currentTurn || currentTurn.playerId !== actor.playerId) {
        throw new AppError(
          AppErrorCode.NOT_PLAYER_TURN,
          'Không đến lượt người chơi này.',
        );
      }

      const updated = await tx.playerTurn.updateMany({
        where: { id: currentTurn.id, completedAt: null },
        data: { completedAt: new Date() },
      });

      if (updated.count === 0) {
        throw new AppError(
          AppErrorCode.NOT_PLAYER_TURN,
          'Lượt này đã được hoàn thành.',
        );
      }

      const remainingTurns = await tx.playerTurn.count({
        where: { round: { gameId, roundNumber: game.roundNumber }, completedAt: null },
      });

      if (remainingTurns === 0) {
        await this.transitionGameAndRoom(tx, {
          gameId,
          roomId: game.roomId,
          from: RoomState.DISCUSSING,
          to: RoomState.VOTING,
        });
      }
    });

    return this.getPublicGameSnapshot(gameId, guestSessionId);
  }

  async vote(gameId: string, targetPlayerId: string, guestSessionId: string) {
    await this.prisma.withAdvisoryTransactionLock(this.gameLockKey(gameId), async (tx) => {
      const actor = await this.findGamePlayer(gameId, guestSessionId, tx);
      const game = await tx.game.findUniqueOrThrow({
        where: { id: gameId },
        include: { players: true, votes: true, room: true },
      });

      if (game.state !== RoomState.VOTING) {
        throw new AppError(
          AppErrorCode.INVALID_ROOM_STATE,
          'Chưa đến giai đoạn bỏ phiếu.',
        );
      }

      const alivePlayerIds = (game.players as Array<GamePlayerRecord>)
        .filter((player) => player.alive)
        .map((player) => player.playerId);
      const existingVotes = (game.votes as Array<VoteRecord>).filter(
        (vote) => vote.roundNumber === game.roundNumber,
      );

      try {
        this.voting.validateVote(
          { voterPlayerId: actor.playerId, targetPlayerId },
          alivePlayerIds,
          existingVotes.map((vote) => vote.voterPlayerId),
        );
      } catch (error) {
        throw new AppError(
          AppErrorCode.INVALID_VOTE,
          error instanceof Error ? error.message : 'Phiếu không hợp lệ.',
        );
      }

      try {
        await tx.vote.create({
          data: {
            gameId,
            roundNumber: game.roundNumber,
            voterPlayerId: actor.playerId,
            targetPlayerId,
          },
        });
      } catch (error) {
        if (this.isUniqueConstraintError(error)) {
          throw new AppError(AppErrorCode.ALREADY_VOTED, 'Bạn đã bỏ phiếu trong vòng này.');
        }
        throw error;
      }

      const voteCount = await tx.vote.count({
        where: { gameId, roundNumber: game.roundNumber },
      });

      if (voteCount >= alivePlayerIds.length) {
        await this.resolveVoteInTransaction(tx, gameId);
      }
    });

    return this.getPublicGameSnapshot(gameId, guestSessionId);
  }

  async advanceGame(gameId: string, guestSessionId: string) {
    await this.prisma.withAdvisoryTransactionLock(this.gameLockKey(gameId), async (tx) => {
      const game = await tx.game.findUniqueOrThrow({
        where: { id: gameId },
        include: { room: { include: { players: true } }, players: true, rounds: true },
      });
      this.requireRoomHost(game.room, guestSessionId);

      if (game.state === RoomState.VOTE_RESULT) {
        await this.advanceAfterVoteResultInTransaction(tx, game);
      } else if (game.state === RoomState.ROUND_END) {
        await this.advanceAfterRoundEndInTransaction(tx, game);
      } else {
        throw new AppError(AppErrorCode.INVALID_ROOM_STATE, 'Chưa thể tiếp tục trận ở giai đoạn này.');
      }
    });

    return this.getPublicGameSnapshot(gameId, guestSessionId);
  }

  async submitMrWhiteGuess(gameId: string, guess: string, guestSessionId: string) {
    await this.prisma.withAdvisoryTransactionLock(this.gameLockKey(gameId), async (tx) => {
      const actor = await this.findGamePlayer(gameId, guestSessionId, tx);
      const game = await tx.game.findUniqueOrThrow({
        where: { id: gameId },
        include: { room: true, players: true },
      });
      this.requireGameState(game, [RoomState.MR_WHITE_GUESS]);

      const settings = game.room.settings as unknown as GameSettings;
      if (!settings.allowMrWhiteGuess) {
        throw new AppError(AppErrorCode.INVALID_GAME_ACTION, 'Mr. White không được đoán trong phòng này.');
      }

      const normalizedGuess = guess.trim();
      if (!normalizedGuess) {
        throw new AppError(AppErrorCode.INVALID_GAME_ACTION, 'Đáp án không được để trống.');
      }

      const actorState = (game.players as Array<GamePlayerRecord>).find(
        (player) => player.playerId === actor.playerId,
      );

      if (
        !actorState ||
        actorState.role !== Role.MR_WHITE ||
        actorState.alive ||
        actorState.eliminatedRound !== game.roundNumber
      ) {
        throw new AppError(AppErrorCode.INVALID_GAME_ACTION, 'Chỉ Mr. White vừa bị loại mới được đoán.');
      }

      const correct = this.mrWhite.isCorrectGuess(normalizedGuess, game.civilianWord);

      this.transitions.assertTransition(RoomState.MR_WHITE_GUESS, RoomState.GAME_OVER);
      await tx.game.update({
        where: { id: gameId },
        data: {
          state: RoomState.GAME_OVER,
          winner: correct ? Winner.MR_WHITE : Winner.CIVILIANS,
          endedAt: new Date(),
        },
      });
      await tx.room.update({
        where: { id: game.roomId },
        data: { status: RoomStatus.FINISHED, state: RoomState.GAME_OVER },
      });
    });

    return this.getPublicGameSnapshot(gameId, guestSessionId);
  }

  async playAgain(gameId: string, guestSessionId: string) {
    const game = await this.prisma.game.findUniqueOrThrow({
      where: { id: gameId },
      include: { room: true },
    });
    const roomCode = this.normalizeRoomCode(game.room.code);

    await this.prisma.withAdvisoryTransactionLock(this.roomLockKey(roomCode), async (tx) => {
      const lockedGame = await tx.game.findUniqueOrThrow({
        where: { id: gameId },
        include: { room: true },
      });

      if (lockedGame.state !== RoomState.GAME_OVER) {
        throw new AppError(AppErrorCode.INVALID_ROOM_STATE, 'Chỉ có thể chơi lại sau khi trận kết thúc.');
      }

      const room = await this.roomsService.requireHostRoom(lockedGame.room.code, guestSessionId, tx);

      await tx.room.update({
        where: { id: room.id },
        data: { status: RoomStatus.WAITING, state: RoomState.CONFIGURING },
      });
      await tx.roomPlayer.updateMany({
        where: { roomId: room.id },
        data: { isReady: false },
      });

      if (room.hostPlayerId) {
        await tx.roomPlayer.update({
          where: { id: room.hostPlayerId },
          data: { isReady: true },
        });
      }
    });

    return this.roomsService.getRoomSnapshot(roomCode, guestSessionId);
  }

  async getPublicGameSnapshot(gameId: string, guestSessionId: string) {
    const game = await this.prisma.game.findUniqueOrThrow({
      where: { id: gameId },
      include: {
        room: { include: { players: true } },
        players: { include: { player: true } },
        votes: true,
        rounds: true,
      },
    });

    const roomPlayers = game.room.players as Array<RoomPlayerRecord>;
    const viewer = roomPlayers.find((player) => player.guestSessionId === guestSessionId);

    if (!viewer) {
      throw new AppError(
        AppErrorCode.FORBIDDEN,
        'Bạn không phải thành viên của trò chơi này.',
        HttpStatus.FORBIDDEN,
      );
    }

    const gamePlayers = game.players as Array<GamePlayerRecord & { player: RoomPlayerRecord }>;
    const viewerGamePlayer = gamePlayers.find((player) => player.playerId === viewer.id);
    const currentTurn = await this.prisma.playerTurn.findFirst({
      where: {
        round: { gameId, roundNumber: game.roundNumber },
        completedAt: null,
      },
      orderBy: { orderIndex: 'asc' },
    });
    const currentRound = game.rounds.find(
      (round: { roundNumber: number }) => round.roundNumber === game.roundNumber,
    );
    const currentRoundVotes = (game.votes as Array<VoteRecord>).filter(
      (vote) => vote.roundNumber === game.roundNumber,
    );
    const settings = game.room.settings as unknown as GameSettings;
    const eligibleToGuessMrWhite = Boolean(
      viewerGamePlayer &&
        game.state === RoomState.MR_WHITE_GUESS &&
        settings.allowMrWhiteGuess &&
        viewerGamePlayer.role === Role.MR_WHITE &&
        !viewerGamePlayer.alive &&
        viewerGamePlayer.eliminatedRound === game.roundNumber,
    );
    const aliveCount = gamePlayers.filter((player) => player.alive).length;

    return {
      id: game.id,
      roomCode: game.room.code,
      state: game.state,
      roundNumber: game.roundNumber,
      winner: game.winner,
      viewerPlayerId: viewer.id,
      viewerIsHost: game.room.hostPlayerId === viewer.id,
      privateRole: viewerGamePlayer
        ? {
            role: viewerGamePlayer.role,
            secretWord: viewerGamePlayer.secretWord,
          }
        : null,
      players: gamePlayers.map((gamePlayer) => ({
        id: gamePlayer.playerId,
        name: gamePlayer.player.name,
        alive: gamePlayer.alive,
        roleSeen: gamePlayer.roleSeen,
        eliminatedRound: gamePlayer.eliminatedRound,
        role: game.state === RoomState.GAME_OVER ? gamePlayer.role : undefined,
      })),
      currentTurnPlayerId: currentTurn?.playerId ?? null,
      hasVoted: currentRoundVotes.some((vote) => vote.voterPlayerId === viewer.id),
      eligibleToGuessMrWhite,
      lastVoteResult: currentRound?.voteSummary ?? null,
      voteProgress: {
        submitted: currentRoundVotes.length,
        required: Math.max(aliveCount, currentRoundVotes.length),
      },
      result:
        game.state === RoomState.GAME_OVER
          ? {
              civilianWord: game.civilianWord,
              undercoverWord: game.undercoverWord,
            }
          : null,
    };
  }

  private async resolveVoteInTransaction(
    tx: Prisma.TransactionClient,
    gameId: string,
  ): Promise<void> {
    const game = await tx.game.findUniqueOrThrow({
      where: { id: gameId },
      include: { players: true, votes: true, room: true },
    });

    if (game.state !== RoomState.VOTING) {
      return;
    }

    const votes = (game.votes as Array<VoteRecord>)
      .filter((vote) => vote.roundNumber === game.roundNumber)
      .map((vote) => ({
        voterPlayerId: vote.voterPlayerId,
        targetPlayerId: vote.targetPlayerId,
      }));

    const result = this.voting.resolve(votes);

    if (result.eliminatedPlayerId) {
      await tx.gamePlayer.update({
        where: {
          gameId_playerId: {
            gameId,
            playerId: result.eliminatedPlayerId,
          },
        },
        data: { alive: false, eliminatedRound: game.roundNumber },
      });
    }

    await tx.gameRound.update({
      where: { gameId_roundNumber: { gameId, roundNumber: game.roundNumber } },
      data: {
        eliminatedPlayerId: result.eliminatedPlayerId,
        voteSummary: result as unknown as Prisma.InputJsonValue,
      },
    });

    await this.transitionGameAndRoom(tx, {
      gameId,
      roomId: game.roomId,
      from: RoomState.VOTING,
      to: RoomState.VOTE_RESULT,
    });
  }

  private async advanceAfterVoteResultInTransaction(
    tx: Prisma.TransactionClient,
    game: {
      id: string;
      roomId: string;
      state: string;
      roundNumber: number;
      room: { settings: unknown };
      rounds: Array<{ roundNumber: number; voteSummary: Prisma.JsonValue | null }>;
      players: Array<GamePlayerRecord>;
    },
  ): Promise<void> {
    this.requireGameState(game, [RoomState.VOTE_RESULT]);

    const settings = game.room.settings as unknown as GameSettings;
    const currentRound = game.rounds.find((round) => round.roundNumber === game.roundNumber);
    const voteSummary = currentRound?.voteSummary as VoteSummaryRecord | null | undefined;
    const eliminated = voteSummary?.eliminatedPlayerId
      ? game.players.find((player) => player.playerId === voteSummary.eliminatedPlayerId)
      : undefined;

    if (eliminated?.role === Role.MR_WHITE && settings.allowMrWhiteGuess) {
      await this.transitionGameAndRoom(tx, {
        gameId: game.id,
        roomId: game.roomId,
        from: RoomState.VOTE_RESULT,
        to: RoomState.MR_WHITE_GUESS,
      });
      return;
    }

    const winner = this.win.evaluate(
      game.players.map((player) => ({ role: player.role as Role, alive: player.alive })),
    );

    if (winner) {
      await this.finishGameInTransaction(tx, game.id, game.roomId, RoomState.VOTE_RESULT, winner);
      return;
    }

    const nextRound = game.roundNumber + 1;

    if (nextRound > settings.maxRounds) {
      await this.finishByCurrentRolesInTransaction(tx, game.id, game.roomId, RoomState.VOTE_RESULT);
      return;
    }

    await this.transitionGameAndRoom(tx, {
      gameId: game.id,
      roomId: game.roomId,
      from: RoomState.VOTE_RESULT,
      to: RoomState.ROUND_END,
    });
  }

  private async advanceAfterRoundEndInTransaction(
    tx: Prisma.TransactionClient,
    game: {
      id: string;
      roomId: string;
      state: string;
      roundNumber: number;
      room: { settings: unknown };
      rounds: Array<{ roundNumber: number; voteSummary: Prisma.JsonValue | null }>;
      players: Array<GamePlayerRecord>;
    },
  ): Promise<void> {
    this.requireGameState(game, [RoomState.ROUND_END]);

    const settings = game.room.settings as unknown as GameSettings;
    const currentRound = game.rounds.find((round) => round.roundNumber === game.roundNumber);
    const voteSummary = currentRound?.voteSummary as VoteSummaryRecord | null | undefined;
    const nextRound = game.roundNumber + 1;
    const nextState = voteSummary?.isTie && settings.tiePolicy === TiePolicy.REVOTE
      ? RoomState.VOTING
      : RoomState.DISCUSSING;

    this.transitions.assertTransition(RoomState.ROUND_END, nextState);
    const round = await tx.gameRound.create({
      data: { gameId: game.id, roundNumber: nextRound },
    });

    if (nextState === RoomState.DISCUSSING) {
      const alivePlayers = game.players.filter((player) => player.alive);
      await tx.playerTurn.createMany({
        data: alivePlayers.map((player, index) => ({
          roundId: round.id,
          playerId: player.playerId,
          orderIndex: index,
        })),
        skipDuplicates: true,
      });
    }

    await tx.game.update({
      where: { id: game.id },
      data: { state: nextState, roundNumber: nextRound },
    });
    await tx.room.update({
      where: { id: game.roomId },
      data: { state: nextState },
    });
  }

  private async finishByCurrentRolesInTransaction(
    tx: Prisma.TransactionClient,
    gameId: string,
    roomId: string,
    from: RoomState = RoomState.VOTE_RESULT,
  ): Promise<void> {
    const players = (await tx.gamePlayer.findMany({
      where: { gameId },
    })) as Array<GamePlayerRecord>;
    const winner =
      this.win.evaluate(players.map((player) => ({ role: player.role as Role, alive: player.alive }))) ??
      Winner.CIVILIANS;

    await this.finishGameInTransaction(tx, gameId, roomId, from, winner);
  }

  private async finishGameInTransaction(
    tx: Prisma.TransactionClient,
    gameId: string,
    roomId: string,
    from: RoomState,
    winner: Winner,
  ): Promise<void> {
    this.transitions.assertTransition(from, RoomState.GAME_OVER);
    await tx.game.update({
      where: { id: gameId },
      data: { state: RoomState.GAME_OVER, winner, endedAt: new Date() },
    });
    await tx.room.update({
      where: { id: roomId },
      data: { status: RoomStatus.FINISHED, state: RoomState.GAME_OVER },
    });
  }

  private async createTurns(
    gameId: string,
    roundNumber: number,
    client: PrismaClientLike = this.prisma,
  ): Promise<void> {
    const game = await client.game.findUniqueOrThrow({
      where: { id: gameId },
      include: { players: true, rounds: true },
    });

    const round =
      game.rounds.find(
        (item: { roundNumber: number }) => item.roundNumber === roundNumber,
      ) ?? (await client.gameRound.create({ data: { gameId, roundNumber } }));

    const alivePlayers = (game.players as Array<GamePlayerRecord>).filter(
      (player) => player.alive,
    );

    await client.playerTurn.createMany({
      data: alivePlayers.map((player, index) => ({
        roundId: round.id,
        playerId: player.playerId,
        orderIndex: index,
      })),
      skipDuplicates: true,
    });
  }

  private async transitionGameAndRoom(
    tx: Prisma.TransactionClient,
    input: { gameId: string; roomId: string; from: RoomState; to: RoomState },
  ): Promise<void> {
    this.transitions.assertTransition(input.from, input.to);
    const updated = await tx.game.updateMany({
      where: { id: input.gameId, state: input.from },
      data: { state: input.to },
    });
    if (updated.count !== 1) {
      throw new AppError(AppErrorCode.INVALID_ROOM_STATE, 'Trạng thái game đã thay đổi.');
    }
    await tx.room.update({
      where: { id: input.roomId },
      data: { state: input.to },
    });
  }

  private assertRoomReadyToStart(room: { status: string; state: string }): void {
    if (
      room.status !== RoomStatus.WAITING ||
      ![RoomState.WAITING, RoomState.CONFIGURING].includes(room.state as RoomState)
    ) {
      throw new AppError(AppErrorCode.INVALID_ROOM_STATE, 'Phòng đã bắt đầu trận.');
    }
  }

  private requireGameState(game: { state: string }, allowedStates: RoomState[]): void {
    if (!allowedStates.includes(game.state as RoomState)) {
      throw new AppError(AppErrorCode.INVALID_ROOM_STATE, 'Thao tác không hợp lệ ở giai đoạn hiện tại.');
    }
  }

  private requireRoomHost(
    room: { hostPlayerId: string | null; players: Array<RoomPlayerRecord> },
    guestSessionId: string,
  ): void {
    const player = room.players.find((item) => item.guestSessionId === guestSessionId);
    if (!player || room.hostPlayerId !== player.id) {
      throw new AppError(AppErrorCode.NOT_ROOM_HOST, 'Chỉ host được thực hiện thao tác này.');
    }
  }

  private isUniqueConstraintError(error: unknown): boolean {
    return (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: string }).code === 'P2002'
    );
  }

  private async findGamePlayer(
    gameId: string,
    guestSessionId: string,
    client: PrismaClientLike = this.prisma,
  ) {
    const roomPlayer = await client.roomPlayer.findFirst({
      where: {
        guestSessionId,
        gamePlayers: { some: { gameId } },
      },
      include: { gamePlayers: { where: { gameId } } },
    });

    if (!roomPlayer) {
      throw new AppError(
        AppErrorCode.PLAYER_NOT_FOUND,
        'Không tìm thấy người chơi trong game.',
      );
    }

    return {
      playerId: roomPlayer.id,
      gamePlayerId: roomPlayer.gamePlayers[0].id,
    };
  }

  private async pickWordPair(
    roomId: string,
    wordPackId?: string,
    language = 'vi',
    client: PrismaClientLike = this.prisma,
  ): Promise<WordPairRecord> {
    const usedGames = await client.game.findMany({
      where: {
        roomId,
        wordPairId: { not: null },
      },
      select: { wordPairId: true },
    });
    const usedWordPairIds = usedGames
      .map((game) => game.wordPairId)
      .filter((wordPairId): wordPairId is string => Boolean(wordPairId));
    const where = {
      wordPack: {
        language,
        ...(wordPackId ? { id: wordPackId } : {}),
      },
    };

    const availablePairs = (await client.wordPair.findMany({
      where: {
        ...where,
        ...(usedWordPairIds.length ? { id: { notIn: usedWordPairIds } } : {}),
      },
    })) as WordPairRecord[];
    const pairs = availablePairs.length
      ? availablePairs
      : ((await client.wordPair.findMany({ where })) as WordPairRecord[]);

    if (!pairs.length) {
      throw new AppError(
        AppErrorCode.INVALID_GAME_ACTION,
        'Không có cặp từ phù hợp.',
      );
    }

    return pairs[Math.floor(Math.random() * pairs.length)];
  }

  private normalizeRoomCode(roomCode: string): string {
    return roomCode.trim().toUpperCase();
  }

  private roomLockKey(roomCode: string): string {
    return `room:${roomCode}`;
  }

  private gameLockKey(gameId: string): string {
    return `game:${gameId}`;
  }
}

import { Role, RoomState, RoomStatus, TiePolicy, Winner } from '@/common/enums';
import { defaultGameSettings, type GameSettings } from '@/modules/games/domain/game-settings';
import { MrWhiteService } from '@/modules/games/domain/mr-white.service';
import { RoleAssignmentService } from '@/modules/games/domain/role-assignment.service';
import { VotingService } from '@/modules/games/domain/voting.service';
import { WinConditionService } from '@/modules/games/domain/win-condition.service';
import { GamesService } from '@/modules/games/games.service';

const hostSessionId = 'session-host';

function settings(overrides: Partial<GameSettings> = {}): GameSettings {
  return {
    ...defaultGameSettings,
    civilianCount: 3,
    undercoverCount: 1,
    hasMrWhite: true,
    maxRounds: 3,
    tiePolicy: TiePolicy.NO_ELIMINATION,
    ...overrides,
  };
}

function room(roomSettings: GameSettings = settings()) {
  return {
    id: 'room-1',
    code: 'ROOM1',
    status: RoomStatus.IN_GAME,
    state: RoomState.VOTE_RESULT,
    settings: roomSettings,
    hostPlayerId: 'player-host',
    players: [
      { id: 'player-host', guestSessionId: hostSessionId, name: 'Host', isReady: true },
      { id: 'player-civilian', guestSessionId: 'session-civilian', name: 'Civilian', isReady: true },
      { id: 'player-undercover', guestSessionId: 'session-undercover', name: 'Undercover', isReady: true },
      { id: 'player-mr-white', guestSessionId: 'session-mr-white', name: 'Mr White', isReady: true },
    ],
  };
}

function player(
  playerId: string,
  role: Role,
  overrides: { alive?: boolean; eliminatedRound?: number | null } = {},
) {
  return {
    id: `game-${playerId}`,
    playerId,
    role,
    secretWord: role === Role.MR_WHITE ? null : `${role}-word`,
    alive: overrides.alive ?? true,
    roleSeen: true,
    eliminatedRound: overrides.eliminatedRound ?? null,
  };
}

function roundSummary(voteSummary: unknown) {
  return [{ roundNumber: 1, voteSummary }];
}

function createService(prisma: unknown, rooms: unknown = {}) {
  return new GamesService(
    prisma as never,
    rooms as never,
    new RoleAssignmentService(),
    new VotingService(),
    new WinConditionService(),
    new MrWhiteService(),
  );
}

function createTransaction() {
  return {
    game: {
      findUniqueOrThrow: jest.fn(),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      update: jest.fn().mockResolvedValue({}),
    },
    room: { update: jest.fn().mockResolvedValue({}) },
    roomPlayer: { findFirst: jest.fn() },
    gamePlayer: { findUniqueOrThrow: jest.fn(), updateMany: jest.fn(), findMany: jest.fn() },
    gameRound: { create: jest.fn().mockResolvedValue({ id: 'round-2' }), update: jest.fn() },
    playerTurn: { findFirst: jest.fn(), count: jest.fn(), createMany: jest.fn().mockResolvedValue({ count: 3 }) },
    vote: { create: jest.fn(), count: jest.fn() },
  };
}

function createLockedPrisma(tx: ReturnType<typeof createTransaction>) {
  return {
    ...tx,
    withAdvisoryTransactionLock: jest.fn(async (_key: string, handler: (client: typeof tx) => Promise<unknown>) => handler(tx)),
  };
}

function expectSnapshotFetch(tx: ReturnType<typeof createTransaction>, prisma: unknown) {
  Object.assign(prisma as object, {
    playerTurn: { findFirst: jest.fn().mockResolvedValue(null) },
  });
  tx.game.findUniqueOrThrow.mockResolvedValueOnce({
    id: 'game-1',
    roomId: 'room-1',
    room: room(),
    state: RoomState.GAME_OVER,
    roundNumber: 1,
    winner: Winner.CIVILIANS,
    players: [
      { ...player('player-host', Role.CIVILIAN), player: room().players[0] },
      { ...player('player-undercover', Role.UNDERCOVER, { alive: false, eliminatedRound: 1 }), player: room().players[2] },
    ],
    votes: [],
    rounds: [{ roundNumber: 1, voteSummary: null }],
    civilianWord: 'Cà phê',
    undercoverWord: 'Trà',
  });
}

describe('GamesService lifecycle branch handling', () => {
  it('advances from vote result to Mr. White guess when Mr. White was eliminated', async () => {
    const tx = createTransaction();
    const prisma = createLockedPrisma(tx);
    const game = {
      id: 'game-1',
      roomId: 'room-1',
      state: RoomState.VOTE_RESULT,
      roundNumber: 1,
      room: room(settings({ allowMrWhiteGuess: true })),
      rounds: roundSummary({ eliminatedPlayerId: 'player-mr-white', isTie: false }),
      players: [
        player('player-host', Role.CIVILIAN),
        player('player-civilian', Role.CIVILIAN),
        player('player-undercover', Role.UNDERCOVER),
        player('player-mr-white', Role.MR_WHITE, { alive: false, eliminatedRound: 1 }),
      ],
    };
    tx.game.findUniqueOrThrow.mockResolvedValueOnce(game);
    expectSnapshotFetch(tx, prisma);

    await createService(prisma).advanceGame('game-1', hostSessionId);

    expect(tx.game.updateMany).toHaveBeenCalledWith({
      where: { id: 'game-1', state: RoomState.VOTE_RESULT },
      data: { state: RoomState.MR_WHITE_GUESS },
    });
    expect(tx.room.update).toHaveBeenCalledWith({
      where: { id: 'room-1' },
      data: { state: RoomState.MR_WHITE_GUESS },
    });
  });

  it('finishes from vote result when the vote eliminated the last undercover', async () => {
    const tx = createTransaction();
    const prisma = createLockedPrisma(tx);
    tx.game.findUniqueOrThrow.mockResolvedValueOnce({
      id: 'game-1',
      roomId: 'room-1',
      state: RoomState.VOTE_RESULT,
      roundNumber: 1,
      room: room(settings({ hasMrWhite: false })),
      rounds: roundSummary({ eliminatedPlayerId: 'player-undercover', isTie: false }),
      players: [
        player('player-host', Role.CIVILIAN),
        player('player-civilian', Role.CIVILIAN),
        player('player-undercover', Role.UNDERCOVER, { alive: false, eliminatedRound: 1 }),
      ],
    });
    expectSnapshotFetch(tx, prisma);

    await createService(prisma).advanceGame('game-1', hostSessionId);

    expect(tx.game.update).toHaveBeenCalledWith({
      where: { id: 'game-1' },
      data: { state: RoomState.GAME_OVER, winner: Winner.CIVILIANS, endedAt: expect.any(Date) },
    });
    expect(tx.room.update).toHaveBeenCalledWith({
      where: { id: 'room-1' },
      data: { status: RoomStatus.FINISHED, state: RoomState.GAME_OVER },
    });
  });

  it('pauses at round end from vote result when no winner is decided', async () => {
    const tx = createTransaction();
    const prisma = createLockedPrisma(tx);
    tx.game.findUniqueOrThrow.mockResolvedValueOnce({
      id: 'game-1',
      roomId: 'room-1',
      state: RoomState.VOTE_RESULT,
      roundNumber: 1,
      room: room(settings({ maxRounds: 3 })),
      rounds: roundSummary({ eliminatedPlayerId: 'player-civilian', isTie: false }),
      players: [
        player('player-host', Role.CIVILIAN),
        player('player-civilian', Role.CIVILIAN, { alive: false, eliminatedRound: 1 }),
        player('player-civilian-2', Role.CIVILIAN),
        player('player-undercover', Role.UNDERCOVER),
        player('player-mr-white', Role.MR_WHITE),
      ],
    });
    expectSnapshotFetch(tx, prisma);

    await createService(prisma).advanceGame('game-1', hostSessionId);

    expect(tx.game.updateMany).toHaveBeenCalledWith({
      where: { id: 'game-1', state: RoomState.VOTE_RESULT },
      data: { state: RoomState.ROUND_END },
    });
  });

  it('starts the next discussion round from round end and creates turns for alive players', async () => {
    const tx = createTransaction();
    const prisma = createLockedPrisma(tx);
    tx.game.findUniqueOrThrow.mockResolvedValueOnce({
      id: 'game-1',
      roomId: 'room-1',
      state: RoomState.ROUND_END,
      roundNumber: 1,
      room: room(settings({ tiePolicy: TiePolicy.NO_ELIMINATION })),
      rounds: roundSummary({ eliminatedPlayerId: 'player-civilian', isTie: false }),
      players: [
        player('player-host', Role.CIVILIAN),
        player('player-civilian', Role.CIVILIAN, { alive: false, eliminatedRound: 1 }),
        player('player-undercover', Role.UNDERCOVER),
        player('player-mr-white', Role.MR_WHITE),
      ],
    });
    expectSnapshotFetch(tx, prisma);

    await createService(prisma).advanceGame('game-1', hostSessionId);

    expect(tx.gameRound.create).toHaveBeenCalledWith({ data: { gameId: 'game-1', roundNumber: 2 } });
    expect(tx.playerTurn.createMany).toHaveBeenCalledWith({
      data: [
        { roundId: 'round-2', playerId: 'player-host', orderIndex: 0 },
        { roundId: 'round-2', playerId: 'player-undercover', orderIndex: 1 },
        { roundId: 'round-2', playerId: 'player-mr-white', orderIndex: 2 },
      ],
      skipDuplicates: true,
    });
    expect(tx.game.update).toHaveBeenCalledWith({
      where: { id: 'game-1' },
      data: { state: RoomState.DISCUSSING, roundNumber: 2 },
    });
  });

  it('returns to voting from round end for revotes', async () => {
    const tx = createTransaction();
    const prisma = createLockedPrisma(tx);
    tx.game.findUniqueOrThrow.mockResolvedValueOnce({
      id: 'game-1',
      roomId: 'room-1',
      state: RoomState.ROUND_END,
      roundNumber: 1,
      room: room(settings({ tiePolicy: TiePolicy.REVOTE })),
      rounds: roundSummary({ eliminatedPlayerId: null, isTie: true }),
      players: [
        player('player-host', Role.CIVILIAN),
        player('player-civilian', Role.CIVILIAN),
        player('player-undercover', Role.UNDERCOVER),
      ],
    });
    expectSnapshotFetch(tx, prisma);

    await createService(prisma).advanceGame('game-1', hostSessionId);

    expect(tx.playerTurn.createMany).not.toHaveBeenCalled();
    expect(tx.game.update).toHaveBeenCalledWith({
      where: { id: 'game-1' },
      data: { state: RoomState.VOTING, roundNumber: 2 },
    });
  });

  it('finishes Mr. White guess with a Mr. White win when the guess is correct', async () => {
    const tx = createTransaction();
    const prisma = createLockedPrisma(tx);
    tx.roomPlayer.findFirst.mockResolvedValue({
      id: 'player-mr-white',
      gamePlayers: [{ id: 'game-player-mr-white' }],
    });
    tx.game.findUniqueOrThrow.mockResolvedValueOnce({
      id: 'game-1',
      roomId: 'room-1',
      state: RoomState.MR_WHITE_GUESS,
      roundNumber: 1,
      room: room(settings({ allowMrWhiteGuess: true })),
      players: [player('player-mr-white', Role.MR_WHITE, { alive: false, eliminatedRound: 1 })],
      civilianWord: 'Bệnh viện',
    });
    expectSnapshotFetch(tx, prisma);

    await createService(prisma).submitMrWhiteGuess('game-1', '  bệnh   viện ', 'session-mr-white');

    expect(tx.game.update).toHaveBeenCalledWith({
      where: { id: 'game-1' },
      data: { state: RoomState.GAME_OVER, winner: Winner.MR_WHITE, endedAt: expect.any(Date) },
    });
  });

  it('rejects Mr. White guesses from non-eligible players', async () => {
    const tx = createTransaction();
    const prisma = createLockedPrisma(tx);
    tx.roomPlayer.findFirst.mockResolvedValue({
      id: 'player-host',
      gamePlayers: [{ id: 'game-player-host' }],
    });
    tx.game.findUniqueOrThrow.mockResolvedValueOnce({
      id: 'game-1',
      roomId: 'room-1',
      state: RoomState.MR_WHITE_GUESS,
      roundNumber: 1,
      room: room(settings({ allowMrWhiteGuess: true })),
      players: [player('player-host', Role.CIVILIAN)],
      civilianWord: 'Bệnh viện',
    });

    await expect(createService(prisma).submitMrWhiteGuess('game-1', 'Bệnh viện', hostSessionId))
      .rejects.toThrow('Chỉ Mr. White vừa bị loại mới được đoán.');
  });

  it('resets room state and readiness under a room advisory lock when host plays again', async () => {
    const roomSnapshot = { code: 'ROOM1' };
    const rooms = {
      requireHostRoom: jest.fn().mockResolvedValue({ id: 'room-1', code: 'ROOM1', hostPlayerId: 'player-host' }),
      getRoomSnapshot: jest.fn().mockResolvedValue(roomSnapshot),
    };
    const tx = {
      game: {
        findUniqueOrThrow: jest.fn().mockResolvedValue({
          id: 'game-1',
          state: RoomState.GAME_OVER,
          room: { code: 'ROOM1' },
        }),
      },
      room: { update: jest.fn().mockResolvedValue({}) },
      roomPlayer: { updateMany: jest.fn().mockResolvedValue({ count: 4 }), update: jest.fn().mockResolvedValue({}) },
    };
    const prisma = {
      game: {
        findUniqueOrThrow: jest.fn().mockResolvedValue({
          id: 'game-1',
          state: RoomState.GAME_OVER,
          room: { code: 'ROOM1' },
        }),
      },
      withAdvisoryTransactionLock: jest.fn(async (_key: string, handler: (client: typeof tx) => Promise<unknown>) => handler(tx)),
    };

    await expect(createService(prisma, rooms).playAgain('game-1', hostSessionId)).resolves.toBe(roomSnapshot);

    expect(prisma.withAdvisoryTransactionLock).toHaveBeenCalledWith('room:ROOM1', expect.any(Function));
    expect(rooms.requireHostRoom).toHaveBeenCalledWith('ROOM1', hostSessionId, tx);
    expect(tx.room.update).toHaveBeenCalledWith({
      where: { id: 'room-1' },
      data: { status: RoomStatus.WAITING, state: RoomState.CONFIGURING },
    });
    expect(tx.roomPlayer.updateMany).toHaveBeenCalledWith({
      where: { roomId: 'room-1' },
      data: { isReady: false },
    });
    expect(tx.roomPlayer.update).toHaveBeenCalledWith({
      where: { id: 'player-host' },
      data: { isReady: true },
    });
    expect(rooms.getRoomSnapshot).toHaveBeenCalledWith('ROOM1', hostSessionId);
  });

  it('re-validates game-over state inside the play-again lock', async () => {
    const rooms = { requireHostRoom: jest.fn(), getRoomSnapshot: jest.fn() };
    const tx = {
      game: {
        findUniqueOrThrow: jest.fn().mockResolvedValue({
          id: 'game-1',
          state: RoomState.DISCUSSING,
          room: { code: 'ROOM1' },
        }),
      },
      room: { update: jest.fn() },
      roomPlayer: { updateMany: jest.fn(), update: jest.fn() },
    };
    const prisma = {
      game: {
        findUniqueOrThrow: jest.fn().mockResolvedValue({
          id: 'game-1',
          state: RoomState.GAME_OVER,
          room: { code: 'ROOM1' },
        }),
      },
      withAdvisoryTransactionLock: jest.fn(async (_key: string, handler: (client: typeof tx) => Promise<unknown>) => handler(tx)),
    };

    await expect(createService(prisma, rooms).playAgain('game-1', hostSessionId))
      .rejects.toThrow('Chỉ có thể chơi lại sau khi trận kết thúc.');
    expect(rooms.requireHostRoom).not.toHaveBeenCalled();
    expect(tx.room.update).not.toHaveBeenCalled();
  });

  it('re-validates host status inside the play-again lock', async () => {
    const rooms = {
      requireHostRoom: jest.fn().mockRejectedValue(new Error('not host')),
      getRoomSnapshot: jest.fn(),
    };
    const tx = {
      game: {
        findUniqueOrThrow: jest.fn().mockResolvedValue({
          id: 'game-1',
          state: RoomState.GAME_OVER,
          room: { code: 'ROOM1' },
        }),
      },
      room: { update: jest.fn() },
      roomPlayer: { updateMany: jest.fn(), update: jest.fn() },
    };
    const prisma = {
      game: {
        findUniqueOrThrow: jest.fn().mockResolvedValue({
          id: 'game-1',
          state: RoomState.GAME_OVER,
          room: { code: 'ROOM1' },
        }),
      },
      withAdvisoryTransactionLock: jest.fn(async (_key: string, handler: (client: typeof tx) => Promise<unknown>) => handler(tx)),
    };

    await expect(createService(prisma, rooms).playAgain('game-1', hostSessionId)).rejects.toThrow('not host');
    expect(rooms.requireHostRoom).toHaveBeenCalledWith('ROOM1', hostSessionId, tx);
    expect(tx.room.update).not.toHaveBeenCalled();
  });
});

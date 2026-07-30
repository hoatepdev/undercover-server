import { MrWhiteService } from '@/modules/games/domain/mr-white.service';
import { RoleAssignmentService } from '@/modules/games/domain/role-assignment.service';
import { StateTransitionService } from '@/modules/games/domain/state-transition.service';
import { VotingService } from '@/modules/games/domain/voting.service';
import { WinConditionService } from '@/modules/games/domain/win-condition.service';
import { GamesService } from '@/modules/games/games.service';
import { RoomsService } from '@/modules/rooms/rooms.service';
import { Role, RoomState, RoomStatus, Winner } from '@/common/enums';

describe('game domain services', () => {
  it('assigns the requested roles', () => {
    const service = new RoleAssignmentService();
    const result = service.assignRoles({ playerIds: ['a', 'b', 'c', 'd'], civilianCount: 3, undercoverCount: 1, hasMrWhite: false });
    expect(result).toHaveLength(4);
    expect(result.filter((item) => item.role === Role.UNDERCOVER)).toHaveLength(1);
  });

  it('validates allowed state transitions', () => {
    const service = new StateTransitionService();
    expect(service.canTransition(RoomState.REVEALING_ROLES, RoomState.DISCUSSING)).toBe(true);
    expect(service.canTransition(RoomState.WAITING, RoomState.GAME_OVER)).toBe(false);
  });

  it('resolves vote counts and ties', () => {
    const service = new VotingService();
    const result = service.resolve([
      { voterPlayerId: 'a', targetPlayerId: 'b' },
      { voterPlayerId: 'c', targetPlayerId: 'b' },
      { voterPlayerId: 'd', targetPlayerId: 'a' },
    ]);
    expect(result.eliminatedPlayerId).toBe('b');
    expect(result.isTie).toBe(false);
  });

  it('detects civilian victory', () => {
    const service = new WinConditionService();
    const winner = service.evaluate([
      { role: Role.CIVILIAN, alive: true },
      { role: Role.CIVILIAN, alive: true },
      { role: Role.UNDERCOVER, alive: false },
    ]);
    expect(winner).toBe(Winner.CIVILIANS);
  });

  it('detects mr white correct guess', () => {
    const service = new MrWhiteService();
    expect(service.isCorrectGuess('  bệnh   viện ', 'Bệnh viện')).toBe(true);
  });

  it('excludes word pairs already used in the same room', async () => {
    const prisma = {
      game: { findMany: jest.fn().mockResolvedValue([{ wordPairId: 'pair-1' }]) },
      wordPair: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'pair-2', civilianWord: 'Mèo', undercoverWord: 'Hổ' },
        ]),
      },
    };
    const service = new GamesService(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    ) as unknown as {
      pickWordPair(roomId: string, wordPackId?: string, language?: string): Promise<{
        id: string;
        civilianWord: string;
        undercoverWord: string;
      }>;
    };

    jest.spyOn(Math, 'random').mockReturnValue(0);
    const pair = await service.pickWordPair('room-1', 'pack-1', 'vi');

    expect(pair.id).toBe('pair-2');
    expect(prisma.wordPair.findMany).toHaveBeenCalledWith({
      where: {
        wordPack: { language: 'vi', id: 'pack-1' },
        id: { notIn: ['pair-1'] },
      },
    });
    jest.restoreAllMocks();
  });

  it('allows reuse after every matching word pair has been used', async () => {
    const prisma = {
      game: { findMany: jest.fn().mockResolvedValue([{ wordPairId: 'pair-1' }]) },
      wordPair: {
        findMany: jest
          .fn()
          .mockResolvedValueOnce([])
          .mockResolvedValueOnce([{ id: 'pair-1', civilianWord: 'Cà phê', undercoverWord: 'Trà' }]),
      },
    };
    const service = new GamesService(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    ) as unknown as {
      pickWordPair(roomId: string, wordPackId?: string, language?: string): Promise<{
        id: string;
        civilianWord: string;
        undercoverWord: string;
      }>;
    };

    jest.spyOn(Math, 'random').mockReturnValue(0);
    const pair = await service.pickWordPair('room-1', 'pack-1', 'vi');

    expect(pair.id).toBe('pair-1');
    expect(prisma.wordPair.findMany).toHaveBeenCalledTimes(2);
    expect(prisma.wordPair.findMany).toHaveBeenLastCalledWith({
      where: { wordPack: { language: 'vi', id: 'pack-1' } },
    });
    jest.restoreAllMocks();
  });
});

describe('RoomsService leaveRoom', () => {
  const baseRoom = {
    id: 'room-1',
    code: 'ROOM1',
    status: RoomStatus.WAITING,
    state: RoomState.WAITING,
    hostPlayerId: 'player-host',
  };

  const hostPlayer = {
    id: 'player-host',
    guestSessionId: 'session-host',
    name: 'Host',
    avatarSeed: 'Host',
    isHost: true,
    isReady: true,
    connected: true,
    joinedAt: new Date('2026-07-16T00:00:00.000Z'),
  };

  const guestPlayer = {
    id: 'player-guest',
    guestSessionId: 'session-guest',
    name: 'Guest',
    avatarSeed: 'Guest',
    isHost: false,
    isReady: false,
    connected: true,
    joinedAt: new Date('2026-07-16T00:01:00.000Z'),
  };

  it('does not request a viewer snapshot after removing a non-last player', async () => {
    const prisma = {
      room: {
        findUnique: jest.fn().mockResolvedValue({ ...baseRoom, players: [hostPlayer, guestPlayer] }),
      },
      roomPlayer: { delete: jest.fn().mockResolvedValue(guestPlayer) },
      withAdvisoryTransactionLock: jest.fn(),
    };
    prisma.withAdvisoryTransactionLock.mockImplementation(
      async (_key: string, handler: (client: typeof prisma) => Promise<unknown>) => handler(prisma),
    );
    const service = new RoomsService(prisma as never);
    const getRoomSnapshot = jest.spyOn(service, 'getRoomSnapshot');

    await expect(service.leaveRoom('ROOM1', 'session-guest')).resolves.toEqual({
      left: true,
      roomCode: 'ROOM1',
      hasRemainingPlayers: true,
    });

    expect(prisma.roomPlayer.delete).toHaveBeenCalledWith({ where: { id: 'player-guest' } });
    expect(getRoomSnapshot).not.toHaveBeenCalled();
  });

  it('cancels the room when the last player leaves', async () => {
    const prisma = {
      room: {
        findUnique: jest.fn().mockResolvedValue({ ...baseRoom, players: [hostPlayer] }),
        update: jest.fn().mockResolvedValue({}),
      },
      roomPlayer: { delete: jest.fn().mockResolvedValue(hostPlayer) },
      withAdvisoryTransactionLock: jest.fn(),
    };
    prisma.withAdvisoryTransactionLock.mockImplementation(
      async (_key: string, handler: (client: typeof prisma) => Promise<unknown>) => handler(prisma),
    );
    const service = new RoomsService(prisma as never);

    await expect(service.leaveRoom('ROOM1', 'session-host')).resolves.toEqual({
      left: true,
      roomCode: 'ROOM1',
      hasRemainingPlayers: false,
    });

    expect(prisma.room.update).toHaveBeenCalledWith({
      where: { id: 'room-1' },
      data: { status: RoomStatus.CANCELLED, state: RoomState.CANCELLED },
    });
  });
});

import { CleanupService } from '@/modules/cleanup/cleanup.service';
import { RoomState, RoomStatus } from '@/common/enums';

function createService(rooms: Array<Record<string, unknown>>) {
  const prisma = {
    room: {
      findMany: jest.fn().mockResolvedValue(rooms),
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
    guestSession: { deleteMany: jest.fn() },
    refreshToken: { deleteMany: jest.fn() },
  };

  return { service: new CleanupService(prisma as never), prisma };
}

describe('CleanupService', () => {
  beforeEach(() => {
    jest.spyOn(global.console, 'log').mockImplementation();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('does not delete expired rooms that are still in game', async () => {
    const { service, prisma } = createService([
      {
        id: 'room-active',
        status: RoomStatus.IN_GAME,
        state: RoomState.VOTING,
        players: [{ connected: true }],
        games: [{ state: RoomState.VOTING }],
      },
    ]);

    await service.cleanupExpiredRooms();

    expect(prisma.room.deleteMany).not.toHaveBeenCalled();
  });

  it('does not delete expired terminal rooms while players are connected', async () => {
    const { service, prisma } = createService([
      {
        id: 'room-connected',
        status: RoomStatus.FINISHED,
        state: RoomState.GAME_OVER,
        players: [{ connected: true }],
        games: [{ state: RoomState.GAME_OVER }],
      },
    ]);

    await service.cleanupExpiredRooms();

    expect(prisma.room.deleteMany).not.toHaveBeenCalled();
  });

  it('deletes only expired terminal rooms with no connected players or active games', async () => {
    const { service, prisma } = createService([
      {
        id: 'room-delete',
        status: RoomStatus.FINISHED,
        state: RoomState.GAME_OVER,
        players: [{ connected: false }],
        games: [{ state: RoomState.GAME_OVER }],
      },
      {
        id: 'room-keep',
        status: RoomStatus.CANCELLED,
        state: RoomState.CANCELLED,
        players: [{ connected: false }],
        games: [{ state: RoomState.DISCUSSING }],
      },
    ]);
    prisma.room.deleteMany.mockResolvedValue({ count: 1 });

    await service.cleanupExpiredRooms();

    expect(prisma.room.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['room-delete'] } },
    });
  });
});

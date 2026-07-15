import { RealtimeGateway } from '@/modules/realtime/realtime.gateway';

describe('RealtimeGateway presence tracking', () => {
  function createGateway() {
    const jwt = { verifyAsync: jest.fn().mockResolvedValue({ sub: 'session-1' }) };
    const config = { getOrThrow: jest.fn().mockReturnValue('secret') };
    const rooms = { setPresenceForGuestSession: jest.fn().mockResolvedValue(['ROOM1']) };
    const games = {};
    const gateway = new RealtimeGateway(jwt as never, config as never, rooms as never, games as never);
    gateway.server = {
      to: jest.fn().mockReturnValue({ emit: jest.fn() }),
      in: jest.fn().mockReturnValue({ fetchSockets: jest.fn().mockResolvedValue([]) }),
    } as never;

    return { gateway, rooms };
  }

  function socket(id: string) {
    return {
      id,
      handshake: { auth: { token: 'token' } },
      data: {},
      emit: jest.fn(),
      disconnect: jest.fn(),
    };
  }

  it('marks a session offline only after its last socket disconnects', async () => {
    const { gateway, rooms } = createGateway();
    const firstSocket = socket('socket-1');
    const secondSocket = socket('socket-2');

    await gateway.handleConnection(firstSocket as never);
    await gateway.handleConnection(secondSocket as never);

    expect(rooms.setPresenceForGuestSession).toHaveBeenCalledTimes(1);
    expect(rooms.setPresenceForGuestSession).toHaveBeenLastCalledWith('session-1', true);

    await gateway.handleDisconnect(firstSocket as never);

    expect(rooms.setPresenceForGuestSession).toHaveBeenCalledTimes(1);

    await gateway.handleDisconnect(secondSocket as never);

    expect(rooms.setPresenceForGuestSession).toHaveBeenCalledTimes(2);
    expect(rooms.setPresenceForGuestSession).toHaveBeenLastCalledWith('session-1', false);
  });
});

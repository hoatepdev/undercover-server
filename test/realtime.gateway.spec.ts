import { RealtimeGateway } from '@/modules/realtime/realtime.gateway';

interface MockSocket {
  id: string;
  handshake: { auth: { token?: string } };
  data: { guestSessionId?: string };
  emit: jest.Mock;
  disconnect: jest.Mock;
  leave: jest.Mock;
}

describe('RealtimeGateway presence tracking', () => {
  function createGateway(options?: { roomSockets?: MockSocket[] }) {
    const auth = { verifyAccessToken: jest.fn().mockResolvedValue({ guestSessionId: 'session-1' }) };
    const rooms = {
      setPresenceForGuestSession: jest.fn().mockResolvedValue(['ROOM1']),
      leaveRoom: jest.fn(),
      kickPlayer: jest.fn(),
      getRoomSnapshot: jest.fn().mockResolvedValue({ code: 'ROOM1' }),
    };
    const games = { getPublicGameSnapshot: jest.fn() };
    const gateway = new RealtimeGateway(auth as never, rooms as never, games as never);
    gateway.server = {
      to: jest.fn().mockReturnValue({ emit: jest.fn() }),
      in: jest.fn().mockReturnValue({
        fetchSockets: jest.fn().mockResolvedValue(options?.roomSockets ?? []),
      }),
      use: jest.fn(),
    } as never;

    return { gateway, auth, rooms, games };
  }

  function socket(id: string, guestSessionId?: string): MockSocket {
    return {
      id,
      handshake: { auth: { token: 'token' } },
      data: guestSessionId ? { guestSessionId } : {},
      emit: jest.fn(),
      disconnect: jest.fn(),
      leave: jest.fn(),
    };
  }

  it('marks a session offline only after its last socket disconnects', async () => {
    const { gateway, rooms } = createGateway();
    const firstSocket = socket('socket-1', 'session-1');
    const secondSocket = socket('socket-2', 'session-1');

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

  it('rejects sockets during the handshake when shared access-token verification fails', async () => {
    const { gateway, auth, rooms } = createGateway();
    auth.verifyAccessToken.mockRejectedValue(new Error('invalid token'));
    const next = jest.fn();
    const client = socket('socket-1');

    gateway.afterInit(gateway.server);
    const middleware = (gateway.server as unknown as { use: jest.Mock }).use.mock.calls[0][0];
    await middleware(client, next);

    expect(next).toHaveBeenCalledWith(new Error('SESSION_EXPIRED'));
    expect(client.disconnect).not.toHaveBeenCalled();
    expect(rooms.setPresenceForGuestSession).not.toHaveBeenCalled();
  });

  it('removes every same-session socket from the room when a player leaves', async () => {
    const leavingTab = socket('socket-1', 'session-leaving');
    const secondTab = socket('socket-2', 'session-leaving');
    const remaining = socket('socket-3', 'session-other');
    const { gateway, rooms } = createGateway({ roomSockets: [leavingTab, secondTab, remaining] });
    rooms.leaveRoom.mockResolvedValue({ left: true, roomCode: 'ROOM1', hasRemainingPlayers: true });

    await gateway.leaveRoom(leavingTab as never, { roomCode: 'ROOM1' });

    expect(leavingTab.leave).toHaveBeenCalledWith('ROOM1');
    expect(secondTab.leave).toHaveBeenCalledWith('ROOM1');
    expect(remaining.leave).not.toHaveBeenCalled();
  });

  it('removes kicked session sockets before broadcasting room updates', async () => {
    const host = socket('socket-host', 'session-host');
    const kicked = socket('socket-kicked', 'session-kicked');
    const remaining = socket('socket-other', 'session-other');
    const { gateway, rooms } = createGateway({ roomSockets: [host, kicked, remaining] });
    rooms.kickPlayer.mockResolvedValue({ roomCode: 'ROOM1', kickedGuestSessionId: 'session-kicked' });
    rooms.getRoomSnapshot.mockImplementation(async (_roomCode: string, guestSessionId: string) => ({
      code: 'ROOM1',
      viewer: guestSessionId,
    }));

    await gateway.kickPlayer(host as never, { roomCode: 'ROOM1', targetPlayerId: 'player-kicked' });

    expect(kicked.emit).toHaveBeenCalledWith('room:player-left', {
      roomCode: 'ROOM1',
      kicked: true,
    });
    expect(kicked.leave).toHaveBeenCalledWith('ROOM1');
    expect(host.emit).toHaveBeenCalledWith('room:updated', { code: 'ROOM1', viewer: 'session-host' });
    expect(remaining.emit).toHaveBeenCalledWith('room:updated', { code: 'ROOM1', viewer: 'session-other' });
  });

  it('skips stale sockets instead of failing room broadcasts', async () => {
    const stale = socket('socket-stale', 'session-stale');
    const valid = socket('socket-valid', 'session-valid');
    const { gateway, rooms } = createGateway({ roomSockets: [stale, valid] });
    rooms.getRoomSnapshot.mockImplementation(async (_roomCode: string, guestSessionId: string) => {
      if (guestSessionId === 'session-stale') throw new Error('forbidden');
      return { code: 'ROOM1', viewer: guestSessionId };
    });

    await (gateway as unknown as { broadcastRoomSnapshot(roomCode: string, eventName: string): Promise<void> })
      .broadcastRoomSnapshot('ROOM1', 'room:updated');

    expect(stale.leave).toHaveBeenCalledWith('ROOM1');
    expect(valid.emit).toHaveBeenCalledWith('room:updated', { code: 'ROOM1', viewer: 'session-valid' });
  });

  it('sanitizes private roles on game broadcasts and evicts stale sockets', async () => {
    const stale = socket('socket-stale', 'session-stale');
    const valid = socket('socket-valid', 'session-valid');
    const { gateway, games } = createGateway({ roomSockets: [stale, valid] });
    games.getPublicGameSnapshot.mockImplementation(async (_gameId: string, guestSessionId: string) => {
      if (guestSessionId === 'session-stale') throw new Error('forbidden');
      return {
        id: 'game-1',
        roomCode: 'ROOM1',
        privateRole: { role: 'CIVILIAN', secretWord: 'secret' },
        voteProgress: { submitted: 0, required: 2 },
        state: 'DISCUSSING',
      };
    });

    await (gateway as unknown as {
      broadcastGameSnapshot(eventName: string, snapshot: {
        id: string;
        roomCode: string;
        privateRole: unknown;
        voteProgress: unknown;
        state: string;
      }): Promise<void>;
    }).broadcastGameSnapshot('game:state-updated', {
      id: 'game-1',
      roomCode: 'ROOM1',
      privateRole: null,
      voteProgress: null,
      state: 'DISCUSSING',
    });

    expect(stale.leave).toHaveBeenCalledWith('ROOM1');
    expect(valid.emit).toHaveBeenCalledWith(
      'game:state-updated',
      expect.objectContaining({ privateRole: null }),
    );
  });
});

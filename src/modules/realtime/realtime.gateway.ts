import { HttpException, HttpStatus, UsePipes, ValidationPipe } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { AppError } from '@/common/app-error';
import { AppErrorCode } from '@/common/enums';
import { AuthService } from '@/modules/auth/auth.service';
import { GamesService } from '@/modules/games/games.service';
import { RoomsService } from '@/modules/rooms/rooms.service';
import { CreateRoomDto } from '@/modules/rooms/dto/create-room.dto';
import { JoinRoomDto } from '@/modules/rooms/dto/join-room.dto';
import { RoomLeaveDto } from './dto/room-leave.dto';
import { RoomKickPlayerDto } from './dto/room-kick-player.dto';
import { RoomTransferHostDto } from './dto/room-transfer-host.dto';
import { GameSyncDto } from './dto/game-sync.dto';
import { RoomSyncDto } from './dto/room-sync.dto';
import { RoomReadyDto } from './dto/room-ready.dto';
import { RoomUpdateSettingsDto } from './dto/room-update-settings.dto';
import { GameStartDto } from './dto/game-start.dto';
import { GameIdDto } from './dto/game-id.dto';
import { GameVoteDto } from './dto/game-vote.dto';
import { GameMrWhiteGuessDto } from './dto/game-mr-white-guess.dto';
import { RealtimeRateLimitService } from './realtime-rate-limit.service';

interface AuthedSocket extends Socket {
  data: {
    guestSessionId?: string;
  };
}

interface RoomSocket {
  id?: string;
  data: {
    guestSessionId?: string;
  };
  emit: (eventName: string, payload: unknown) => void;
  leave: (room: string) => void | Promise<void>;
}

interface GameSnapshot {
  id: string;
  roomCode: string;
  privateRole: unknown;
  voteProgress: unknown;
  state: string;
}

@WebSocketGateway({
  cors: {
    origin: process.env.CLIENT_URL ?? 'http://localhost:9010',
    credentials: true,
  },
})
@UsePipes(new ValidationPipe({ whitelist: true, transform: true }))
export class RealtimeGateway implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer() server!: Server;
  private readonly socketsByGuestSession = new Map<string, Set<string>>();

  constructor(
    private readonly auth: AuthService,
    private readonly rooms: RoomsService,
    private readonly games: GamesService,
    private readonly rateLimit: RealtimeRateLimitService,
  ) {}

  afterInit(server: Server): void {
    server.use(async (client: AuthedSocket, next) => {
      try {
        const token = client.handshake.auth?.token as string | undefined;
        if (!token) {
          throw new Error('missing token');
        }

        const verified = await this.auth.verifyAccessToken(token);
        client.data.guestSessionId = verified.guestSessionId;
        next();
      } catch {
        next(new Error('SESSION_EXPIRED'));
      }
    });
  }

  async handleConnection(client: AuthedSocket): Promise<void> {
    if (!client.data.guestSessionId) {
      client.disconnect();
      return;
    }

    await this.trackSocketPresence(client.data.guestSessionId, client.id);
  }

  async handleDisconnect(client: AuthedSocket): Promise<void> {
    if (!client.data.guestSessionId) {
      return;
    }

    await this.untrackSocketPresence(client.data.guestSessionId, client.id);
  }

  @SubscribeMessage('room:create')
  async createRoom(@ConnectedSocket() client: AuthedSocket, @MessageBody() body: CreateRoomDto) {
    await this.runAction(client, 'room:create', 'Không thể tạo phòng.', async () => {
      const snapshot = await this.rooms.createRoom(body, this.requireSession(client));
      await client.join(snapshot.code);
      client.emit('room:created', snapshot);
      await this.broadcastRoomSnapshot(snapshot.code, 'room:updated');
    });
  }

  @SubscribeMessage('room:join')
  async joinRoom(@ConnectedSocket() client: AuthedSocket, @MessageBody() body: JoinRoomDto) {
    await this.runAction(client, 'room:join', 'Không thể vào phòng.', async () => {
      const snapshot = await this.rooms.joinRoom(body, this.requireSession(client));
      await client.join(snapshot.code);
      client.emit('room:updated', snapshot);
      await this.broadcastRoomSnapshot(snapshot.code, 'room:player-joined');
      await this.broadcastRoomSnapshot(snapshot.code, 'room:updated');
    });
  }

  @SubscribeMessage('room:leave')
  async leaveRoom(
    @ConnectedSocket() client: AuthedSocket,
    @MessageBody() dto: RoomLeaveDto,
  ) {
    await this.runAction(client, 'room:leave', 'Không thể rời phòng.', async () => {
      const guestSessionId = this.requireSession(client);
      const result = await this.rooms.leaveRoom(dto.roomCode, guestSessionId);
      await this.removeGuestSessionSocketsFromRoom(dto.roomCode, guestSessionId, {
        eventName: 'room:player-left',
        payload: { roomCode: dto.roomCode },
      });

      if (result.hasRemainingPlayers) {
        await this.broadcastRoomSnapshot(dto.roomCode, 'room:player-left');
        await this.broadcastRoomSnapshot(dto.roomCode, 'room:updated');
      }
    });
  }

  @SubscribeMessage('room:kick-player')
  async kickPlayer(
    @ConnectedSocket() client: AuthedSocket,
    @MessageBody() dto: RoomKickPlayerDto,
  ) {
    await this.runAction(
      client,
      'room:kick-player',
      'Không thể mời người chơi ra khỏi phòng.',
      async () => {
        const result = await this.rooms.kickPlayer(
          dto.roomCode,
          dto.targetPlayerId,
          this.requireSession(client),
        );
        await this.removeGuestSessionSocketsFromRoom(dto.roomCode, result.kickedGuestSessionId, {
          eventName: 'room:player-left',
          payload: { roomCode: dto.roomCode, kicked: true },
          errorMessage: 'Bạn đã bị mời ra khỏi phòng.',
        });
        await this.broadcastRoomSnapshot(dto.roomCode, 'room:updated');
      },
    );
  }

  @SubscribeMessage('room:transfer-host')
  async transferHost(
    @ConnectedSocket() client: AuthedSocket,
    @MessageBody() dto: RoomTransferHostDto,
  ) {
    await this.runAction(client, 'room:transfer-host', 'Không thể chuyển host.', async () => {
      await this.rooms.transferHost(
        dto.roomCode,
        dto.targetPlayerId,
        this.requireSession(client),
      );
      await this.broadcastRoomSnapshot(dto.roomCode, 'room:updated');
    });
  }

  @SubscribeMessage('game:sync')
  async sync(
    @ConnectedSocket() client: AuthedSocket,
    @MessageBody() dto: GameSyncDto,
  ) {
    await this.runAction(client, 'game:sync', 'Không thể đồng bộ trận.', async () => {
      const guestSessionId = this.requireSession(client);

      if (dto.roomCode) {
        await client.join(dto.roomCode);
        client.emit(
          'game:sync-result',
          await this.rooms.getRoomSnapshot(dto.roomCode, guestSessionId),
        );
      }

      if (dto.gameId) {
        const snapshot = await this.games.getPublicGameSnapshot(dto.gameId, guestSessionId);
        await client.join(snapshot.roomCode);
        client.emit('game:sync-result', snapshot);
      }
    });
  }

  @SubscribeMessage('room:sync')
  async syncRoom(
    @ConnectedSocket() client: AuthedSocket,
    @MessageBody() dto: RoomSyncDto,
  ) {
    await this.runAction(client, 'room:sync', 'Không thể đồng bộ phòng.', async () => {
      const guestSessionId = this.requireSession(client);
      await client.join(dto.roomCode);
      client.emit(
        'game:sync-result',
        await this.rooms.getRoomSnapshot(dto.roomCode, guestSessionId),
      );
      await this.broadcastRoomSnapshot(dto.roomCode, 'room:updated');
    });
  }

  @SubscribeMessage('room:ready')
  async ready(
    @ConnectedSocket() client: AuthedSocket,
    @MessageBody() dto: RoomReadyDto,
  ) {
    await this.runAction(
      client,
      'room:ready',
      'Không thể cập nhật trạng thái sẵn sàng.',
      async () => {
        await this.rooms.setReady(dto.roomCode, dto.ready, this.requireSession(client));
        await this.broadcastRoomSnapshot(dto.roomCode, 'room:updated');
      },
    );
  }

  @SubscribeMessage('room:update-settings')
  async settings(
    @ConnectedSocket() client: AuthedSocket,
    @MessageBody() dto: RoomUpdateSettingsDto,
  ) {
    await this.runAction(
      client,
      'room:update-settings',
      'Không thể cập nhật cài đặt phòng.',
      async () => {
        await this.rooms.updateSettings(dto.roomCode, dto.settings, this.requireSession(client));
        await this.broadcastRoomSnapshot(dto.roomCode, 'room:updated');
      },
    );
  }

  @SubscribeMessage('game:start')
  async start(@ConnectedSocket() client: AuthedSocket, @MessageBody() dto: GameStartDto) {
    await this.runAction(client, 'game:start', 'Không thể bắt đầu trận.', async () => {
      const snapshot = await this.games.startGame(dto.roomCode, this.requireSession(client));
      await this.broadcastGameSnapshot('game:started', snapshot);
      await this.broadcastGameSnapshot('game:state-updated', snapshot);
      await this.emitPrivateRolesToRoom(snapshot.roomCode, snapshot.id);
    });
  }

  @SubscribeMessage('game:role-seen')
  async roleSeen(@ConnectedSocket() client: AuthedSocket, @MessageBody() dto: GameIdDto) {
    await this.runAction(client, 'game:role-seen', 'Không thể xác nhận đã xem vai.', async () => {
      const snapshot = await this.games.markRoleSeen(dto.gameId, this.requireSession(client));
      await this.broadcastGameSnapshot('game:state-updated', snapshot);
    });
  }

  @SubscribeMessage('game:turn-complete')
  async turn(@ConnectedSocket() client: AuthedSocket, @MessageBody() dto: GameIdDto) {
    await this.runAction(client, 'game:turn-complete', 'Không thể hoàn thành lượt.', async () => {
      const snapshot = await this.games.completeTurn(dto.gameId, this.requireSession(client));
      await this.broadcastGameSnapshot('game:turn-updated', snapshot);
      await this.broadcastGameSnapshot('game:state-updated', snapshot);
    });
  }

  @SubscribeMessage('game:vote')
  async vote(
    @ConnectedSocket() client: AuthedSocket,
    @MessageBody() dto: GameVoteDto,
  ) {
    await this.runAction(client, 'game:vote', 'Không thể gửi phiếu bầu.', async () => {
      const snapshot = await this.games.vote(
        dto.gameId,
        dto.targetPlayerId,
        this.requireSession(client),
      );
      this.server.to(snapshot.roomCode).emit('game:vote-progress', snapshot.voteProgress);
      await this.broadcastGameSnapshot('game:state-updated', snapshot);

      if (snapshot.state !== 'VOTING') {
        await this.broadcastGameSnapshot('game:vote-result', snapshot);
        await this.broadcastGameSnapshot('game:player-eliminated', snapshot);
      }

      if (snapshot.state === 'GAME_OVER') {
        await this.broadcastGameSnapshot('game:finished', snapshot);
      }

      if (snapshot.state === 'MR_WHITE_GUESS') {
        await this.broadcastGameSnapshot('game:mr-white-guess-required', snapshot);
      }
    });
  }

  @SubscribeMessage('game:mr-white-guess')
  async guess(
    @ConnectedSocket() client: AuthedSocket,
    @MessageBody() dto: GameMrWhiteGuessDto,
  ) {
    await this.runAction(client, 'game:mr-white-guess', 'Không thể gửi đáp án.', async () => {
      const snapshot = await this.games.submitMrWhiteGuess(
        dto.gameId,
        dto.guess,
        this.requireSession(client),
      );
      await this.broadcastGameSnapshot('game:finished', snapshot);
      await this.broadcastGameSnapshot('game:state-updated', snapshot);
    });
  }

  @SubscribeMessage('game:advance')
  async advance(@ConnectedSocket() client: AuthedSocket, @MessageBody() dto: GameIdDto) {
    await this.runAction(client, 'game:advance', 'Không thể tiếp tục trận.', async () => {
      const snapshot = await this.games.advanceGame(dto.gameId, this.requireSession(client));
      await this.broadcastGameSnapshot('game:state-updated', snapshot);

      if (snapshot.state === 'MR_WHITE_GUESS') {
        await this.broadcastGameSnapshot('game:mr-white-guess-required', snapshot);
      }

      if (snapshot.state === 'GAME_OVER') {
        await this.broadcastGameSnapshot('game:finished', snapshot);
      }
    });
  }

  @SubscribeMessage('game:play-again')
  async playAgain(
    @ConnectedSocket() client: AuthedSocket,
    @MessageBody() dto: GameIdDto,
  ) {
    await this.runAction(client, 'game:play-again', 'Không thể chơi lại.', async () => {
      const snapshot = await this.games.playAgain(dto.gameId, this.requireSession(client));
      await this.broadcastRoomSnapshot(snapshot.code, 'room:updated');
    });
  }

  private async runAction(
    client: AuthedSocket,
    action: string,
    fallback: string,
    handler: () => Promise<void>,
  ): Promise<void> {
    try {
      const guestSessionId = this.requireSession(client);
      await this.auth.assertSessionActive(guestSessionId);
      this.rateLimit.assertAllowed(guestSessionId, action);
      await handler();
    } catch (error) {
      const payload = {
        action,
        code: this.getErrorCode(error),
        message: this.getErrorMessage(error, fallback),
      };
      client.emit('action:error', payload);
      client.emit('room:error', payload);

      if (payload.code === AppErrorCode.SESSION_EXPIRED) {
        client.disconnect();
      }
    }
  }

  private getErrorMessage(error: unknown, fallback: string): string {
    if (error instanceof HttpException) {
      const response = error.getResponse();
      if (typeof response === 'object' && response && 'message' in response) {
        const message = response.message;
        if (typeof message === 'string') return message;
      }
    }

    return error instanceof Error ? error.message : fallback;
  }

  private getErrorCode(error: unknown): string | undefined {
    if (error instanceof HttpException) {
      const response = error.getResponse();
      if (typeof response === 'object' && response && 'code' in response) {
        const code = response.code;
        if (typeof code === 'string') return code;
      }
    }

    return undefined;
  }

  private async trackSocketPresence(guestSessionId: string, socketId: string): Promise<void> {
    const sockets = this.socketsByGuestSession.get(guestSessionId) ?? new Set<string>();
    const wasOffline = sockets.size === 0;
    sockets.add(socketId);
    this.socketsByGuestSession.set(guestSessionId, sockets);

    if (wasOffline) {
      await this.broadcastPresence(guestSessionId, true);
    }
  }

  private async untrackSocketPresence(guestSessionId: string, socketId: string): Promise<void> {
    const sockets = this.socketsByGuestSession.get(guestSessionId);
    if (!sockets) {
      return;
    }

    sockets.delete(socketId);

    if (sockets.size > 0) {
      return;
    }

    this.socketsByGuestSession.delete(guestSessionId);
    await this.broadcastPresence(guestSessionId, false);
  }

  private async broadcastPresence(guestSessionId: string, connected: boolean): Promise<void> {
    const roomCodes = await this.rooms.setPresenceForGuestSession(guestSessionId, connected);

    await Promise.all(
      roomCodes.map(async (roomCode) => {
        this.server.to(roomCode).emit('room:presence', { guestSessionId, connected });
        await this.broadcastRoomSnapshot(roomCode, 'room:updated');
      }),
    );
  }

  private async broadcastRoomSnapshot(roomCode: string, eventName: string): Promise<void> {
    const sockets = await this.getRoomSockets(roomCode);

    await Promise.all(
      sockets.map(async (socket) => {
        if (!socket.data.guestSessionId) {
          return;
        }

        try {
          socket.emit(
            eventName,
            await this.rooms.getRoomSnapshot(roomCode, socket.data.guestSessionId),
          );
        } catch {
          await this.removeSocketFromRoom(socket, roomCode);
        }
      }),
    );
  }

  private async emitPrivateRolesToRoom(roomCode: string, gameId: string): Promise<void> {
    const sockets = await this.getRoomSockets(roomCode);

    await Promise.all(
      sockets.map(async (socket) => {
        if (!socket.data.guestSessionId) {
          return;
        }

        try {
          const snapshot = await this.games.getPublicGameSnapshot(gameId, socket.data.guestSessionId);
          socket.emit('game:private-role', snapshot.privateRole);
        } catch {
          await this.removeSocketFromRoom(socket, roomCode);
        }
      }),
    );
  }

  private async broadcastGameSnapshot(eventName: string, snapshot: GameSnapshot): Promise<void> {
    const sockets = await this.getRoomSockets(snapshot.roomCode);

    await Promise.all(
      sockets.map(async (socket) => {
        if (!socket.data.guestSessionId) {
          return;
        }

        try {
          const personalizedSnapshot = await this.games.getPublicGameSnapshot(
            snapshot.id,
            socket.data.guestSessionId,
          );
          socket.emit(eventName, this.sanitizeGameSnapshot(personalizedSnapshot));
        } catch {
          await this.removeSocketFromRoom(socket, snapshot.roomCode);
        }
      }),
    );
  }

  private sanitizeGameSnapshot<T extends GameSnapshot>(
    snapshot: T,
  ): Omit<T, 'privateRole'> & {
    privateRole: null;
  } {
    return { ...snapshot, privateRole: null };
  }

  private async getRoomSockets(roomCode: string): Promise<RoomSocket[]> {
    return (await this.server.in(roomCode).fetchSockets()) as Array<RoomSocket>;
  }

  private async removeGuestSessionSocketsFromRoom(
    roomCode: string,
    guestSessionId: string,
    notification?: { eventName: string; payload: unknown; errorMessage?: string },
  ): Promise<void> {
    const sockets = await this.getRoomSockets(roomCode);
    await Promise.all(
      sockets
        .filter((socket) => socket.data.guestSessionId === guestSessionId)
        .map(async (socket) => {
          if (notification) {
            socket.emit(notification.eventName, notification.payload);
            if (notification.errorMessage) {
              socket.emit('room:error', {
                code: AppErrorCode.PLAYER_NOT_FOUND,
                message: notification.errorMessage,
              });
            }
          }
          await this.removeSocketFromRoom(socket, roomCode);
        }),
    );
  }

  private async removeSocketFromRoom(socket: RoomSocket, roomCode: string): Promise<void> {
    await socket.leave(roomCode);
  }

  private requireSession(client: AuthedSocket): string {
    if (!client.data.guestSessionId) {
      throw new AppError(
        AppErrorCode.SESSION_EXPIRED,
        'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
        HttpStatus.UNAUTHORIZED,
      );
    }

    return client.data.guestSessionId;
  }
}

import { randomInt } from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { AppError } from '@/common/app-error';
import { AppErrorCode, RoomState, RoomStatus, TiePolicy } from '@/common/enums';
import {
  defaultGameSettings,
  validateGameSettings,
  type GameSettings,
} from '@/modules/games/domain/game-settings';
import { CreateRoomDto } from './dto/create-room.dto';
import { JoinRoomDto } from './dto/join-room.dto';
import { UpdateRoomSettingsDto } from './dto/update-room-settings.dto';

interface RoomPlayerRecord {
  id: string;
  guestSessionId: string;
  name: string;
  avatarSeed: string;
  isHost: boolean;
  isReady: boolean;
  connected: boolean;
  joinedAt: Date;
}

type PrismaClientLike = PrismaService | Prisma.TransactionClient;

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateRoomCode(length = 6): string {
  return Array.from({ length }, () => {
    const index = randomInt(0, ROOM_CODE_ALPHABET.length);
    return ROOM_CODE_ALPHABET[index];
  }).join('');
}

@Injectable()
export class RoomsService {
  constructor(private readonly prisma: PrismaService) {}

  async createRoom(dto: CreateRoomDto, guestSessionId: string) {
    const settings = { ...defaultGameSettings, ...dto.settings } satisfies GameSettings;
    const expiresAt = new Date(Date.now() + 180 * 60_000);
    const roomCode = await this.uniqueRoomCode();

    const room = await this.prisma.room.create({
      data: {
        code: roomCode,
        settings,
        expiresAt,
        players: {
          create: {
            guestSessionId,
            name: dto.hostName,
            avatarSeed: dto.hostName,
            isHost: true,
            isReady: true,
          },
        },
      },
      include: { players: true },
    });

    const host = room.players[0];

    await this.prisma.room.update({
      where: { id: room.id },
      data: { hostPlayerId: host.id },
    });

    return this.getRoomSnapshot(room.code, guestSessionId);
  }

  async joinRoom(dto: JoinRoomDto, guestSessionId: string) {
    const roomCode = this.normalizeRoomCode(dto.code);
    const playerName = dto.playerName.trim();

    if (!playerName) {
      throw new AppError(AppErrorCode.INVALID_GAME_ACTION, 'Tên người chơi không được để trống.');
    }

    await this.prisma.withAdvisoryTransactionLock(this.roomLockKey(roomCode), async (tx) => {
      const room = await tx.room.findUnique({
        where: { code: roomCode },
        include: { players: true },
      });

      if (!room) {
        throw new AppError(AppErrorCode.ROOM_NOT_FOUND, 'Không tìm thấy phòng.');
      }

      if (room.status !== RoomStatus.WAITING) {
        throw new AppError(AppErrorCode.ROOM_ALREADY_STARTED, 'Phòng đã bắt đầu.');
      }

      if (room.players.length >= 10) {
        throw new AppError(AppErrorCode.ROOM_FULL, 'Phòng đã đầy.');
      }

      const existing = (room.players as Array<RoomPlayerRecord>).find(
        (player) => player.guestSessionId === guestSessionId,
      );

      if (existing) {
        return;
      }

      const duplicatedName = (room.players as Array<RoomPlayerRecord>).some(
        (player) => player.name.toLowerCase() === playerName.toLowerCase(),
      );

      if (duplicatedName) {
        throw new AppError(AppErrorCode.INVALID_GAME_ACTION, 'Tên này đã có trong phòng.');
      }

      try {
        await tx.roomPlayer.create({
          data: {
            roomId: room.id,
            guestSessionId,
            name: playerName,
            avatarSeed: playerName,
          },
        });
      } catch (error) {
        if (this.isUniqueConstraintError(error)) {
          throw new AppError(AppErrorCode.INVALID_GAME_ACTION, 'Tên này đã có trong phòng.');
        }
        throw error;
      }
    });

    return this.getRoomSnapshot(roomCode, guestSessionId);
  }

  async leaveRoom(codeValue: string, guestSessionId: string) {
    const roomCode = this.normalizeRoomCode(codeValue);

    return this.prisma.withAdvisoryTransactionLock(this.roomLockKey(roomCode), async (tx) => {
      const room = await tx.room.findUnique({
        where: { code: roomCode },
        include: { players: { orderBy: { joinedAt: 'asc' } } },
      });

      if (!room) {
        throw new AppError(AppErrorCode.ROOM_NOT_FOUND, 'Không tìm thấy phòng.');
      }

      this.assertRoomCanMutateBeforeGame(room);

      const players = room.players as Array<RoomPlayerRecord>;
      const leavingPlayer = players.find((player) => player.guestSessionId === guestSessionId);

      if (!leavingPlayer) {
        throw new AppError(AppErrorCode.PLAYER_NOT_FOUND, 'Không tìm thấy người chơi.');
      }

      await tx.roomPlayer.delete({ where: { id: leavingPlayer.id } });

      const remainingPlayers = players.filter((player) => player.id !== leavingPlayer.id);

      if (remainingPlayers.length === 0) {
        await tx.room.update({
          where: { id: room.id },
          data: { status: RoomStatus.CANCELLED, state: RoomState.CANCELLED },
        });
        return { left: true, roomCode, hasRemainingPlayers: false };
      }

      if (room.hostPlayerId === leavingPlayer.id) {
        await this.setHost(room.id, remainingPlayers[0].id, tx);
      }

      return {
        left: true,
        roomCode,
        hasRemainingPlayers: true,
      };
    });
  }

  async kickPlayer(codeValue: string, targetPlayerId: string, guestSessionId: string) {
    const roomCode = this.normalizeRoomCode(codeValue);

    return this.prisma.withAdvisoryTransactionLock(this.roomLockKey(roomCode), async (tx) => {
      const room = await this.requireHostRoom(roomCode, guestSessionId, tx);
      this.assertRoomCanMutateBeforeGame(room);

      if (room.hostPlayerId === targetPlayerId) {
        throw new AppError(AppErrorCode.INVALID_GAME_ACTION, 'Host không thể tự loại mình.');
      }

      const target = (room.players as Array<RoomPlayerRecord>).find(
        (player) => player.id === targetPlayerId,
      );

      if (!target) {
        throw new AppError(AppErrorCode.PLAYER_NOT_FOUND, 'Không tìm thấy người chơi.');
      }

      await tx.roomPlayer.delete({ where: { id: target.id } });

      return {
        roomCode,
        kickedGuestSessionId: target.guestSessionId,
      };
    });
  }

  async transferHost(codeValue: string, targetPlayerId: string, guestSessionId: string) {
    const roomCode = this.normalizeRoomCode(codeValue);

    await this.prisma.withAdvisoryTransactionLock(this.roomLockKey(roomCode), async (tx) => {
      const room = await this.requireHostRoom(roomCode, guestSessionId, tx);
      this.assertRoomCanMutateBeforeGame(room);

      const target = (room.players as Array<RoomPlayerRecord>).find(
        (player) => player.id === targetPlayerId,
      );

      if (!target) {
        throw new AppError(AppErrorCode.PLAYER_NOT_FOUND, 'Không tìm thấy người chơi.');
      }

      await this.setHost(room.id, targetPlayerId, tx);
    });

    return this.getRoomSnapshot(roomCode, guestSessionId);
  }

  async updateSettings(
    codeValue: string,
    dto: UpdateRoomSettingsDto,
    guestSessionId: string,
  ) {
    const roomCode = this.normalizeRoomCode(codeValue);

    await this.prisma.withAdvisoryTransactionLock(this.roomLockKey(roomCode), async (tx) => {
      const room = await this.requireHostRoom(roomCode, guestSessionId, tx);
      this.assertRoomCanMutateBeforeGame(room);

      const nextSettings = { ...(room.settings as unknown as GameSettings), ...dto };

      if (nextSettings.tiePolicy === TiePolicy.HOST_DECIDES) {
        throw new AppError(
          AppErrorCode.INVALID_GAME_ACTION,
          'Chế độ host quyết định khi hòa chưa được hỗ trợ.',
        );
      }

      await tx.room.update({
        where: { id: room.id },
        data: { settings: nextSettings, state: RoomState.CONFIGURING },
      });
    });

    return this.getRoomSnapshot(roomCode, guestSessionId);
  }

  async setReady(codeValue: string, ready: boolean, guestSessionId: string) {
    const roomCode = this.normalizeRoomCode(codeValue);

    await this.prisma.withAdvisoryTransactionLock(this.roomLockKey(roomCode), async (tx) => {
      const room = await tx.room.findUnique({
        where: { code: roomCode },
        include: { players: true },
      });

      if (!room) {
        throw new AppError(AppErrorCode.ROOM_NOT_FOUND, 'Không tìm thấy phòng.');
      }

      this.assertRoomCanMutateBeforeGame(room);

      const player = (room.players as Array<RoomPlayerRecord>).find(
        (item) => item.guestSessionId === guestSessionId,
      );

      if (!player) {
        throw new AppError(AppErrorCode.PLAYER_NOT_FOUND, 'Không tìm thấy người chơi.');
      }

      await tx.roomPlayer.update({
        where: { id: player.id },
        data: { isReady: ready },
      });
    });

    return this.getRoomSnapshot(roomCode, guestSessionId);
  }

  async setPresenceForGuestSession(
    guestSessionId: string,
    connected: boolean,
  ): Promise<string[]> {
    const roomPlayers = await this.prisma.roomPlayer.findMany({
      where: { guestSessionId },
      include: { room: true },
    });

    if (roomPlayers.length === 0) {
      return [];
    }

    await this.prisma.roomPlayer.updateMany({
      where: { guestSessionId },
      data: {
        connected,
        disconnectedAt: connected ? null : new Date(),
      },
    });

    return [...new Set(roomPlayers.map((player) => player.room.code))];
  }

  async getRoomSnapshot(codeValue: string, guestSessionId: string) {
    const roomCode = this.normalizeRoomCode(codeValue);
    const room = await this.prisma.room.findUnique({
      where: { code: roomCode },
      include: {
        players: { orderBy: { joinedAt: 'asc' } },
        games: { orderBy: { startedAt: 'desc' }, take: 1 },
      },
    });

    if (!room) {
      throw new AppError(AppErrorCode.ROOM_NOT_FOUND, 'Không tìm thấy phòng.');
    }

    const players = room.players as Array<RoomPlayerRecord>;
    const viewer = players.find((player) => player.guestSessionId === guestSessionId);

    if (!viewer) {
      throw new AppError(
        AppErrorCode.FORBIDDEN,
        'Bạn không phải thành viên của phòng này.',
        HttpStatus.FORBIDDEN,
      );
    }

    return {
      id: room.id,
      code: room.code,
      status: room.status,
      state: room.state,
      settings: room.settings,
      hostPlayerId: room.hostPlayerId,
      currentGameId: room.games[0]?.id ?? null,
      viewerPlayerId: viewer.id,
      players: players.map((player) => ({
        id: player.id,
        name: player.name,
        avatarSeed: player.avatarSeed,
        isHost: player.isHost,
        isReady: player.isReady,
        connected: player.connected,
      })),
    };
  }

  async requireHostRoom(
    codeValue: string,
    guestSessionId: string,
    client: PrismaClientLike = this.prisma,
  ) {
    const roomCode = this.normalizeRoomCode(codeValue);
    const room = await client.room.findUnique({
      where: { code: roomCode },
      include: { players: true },
    });

    if (!room) {
      throw new AppError(AppErrorCode.ROOM_NOT_FOUND, 'Không tìm thấy phòng.');
    }

    const player = (room.players as Array<RoomPlayerRecord>).find(
      (item) => item.guestSessionId === guestSessionId,
    );

    if (!player || room.hostPlayerId !== player.id) {
      throw new AppError(
        AppErrorCode.NOT_ROOM_HOST,
        'Chỉ host được thực hiện thao tác này.',
      );
    }

    return room;
  }

  validateStartSettings(settings: GameSettings, playerCount: number): void {
    const errors = validateGameSettings(settings, playerCount);
    if (errors.length) {
      throw new AppError(AppErrorCode.INVALID_GAME_ACTION, errors.join(' '));
    }
  }

  private normalizeRoomCode(codeValue: string): string {
    return codeValue.trim().toUpperCase();
  }

  private roomLockKey(roomCode: string): string {
    return `room:${roomCode}`;
  }

  private assertRoomCanMutateBeforeGame(room: { status: string; state: string }): void {
    if (
      room.status !== RoomStatus.WAITING ||
      ![RoomState.WAITING, RoomState.CONFIGURING].includes(room.state as RoomState)
    ) {
      throw new AppError(
        AppErrorCode.INVALID_ROOM_STATE,
        'Không thể thực hiện thao tác này khi trận đã bắt đầu.',
      );
    }
  }

  private async setHost(
    roomId: string,
    targetPlayerId: string,
    client: PrismaClientLike = this.prisma,
  ): Promise<void> {
    if (client === this.prisma) {
      await this.prisma.$transaction([
        this.prisma.roomPlayer.updateMany({
          where: { roomId },
          data: { isHost: false },
        }),
        this.prisma.roomPlayer.update({
          where: { id: targetPlayerId },
          data: { isHost: true, isReady: true },
        }),
        this.prisma.room.update({
          where: { id: roomId },
          data: { hostPlayerId: targetPlayerId },
        }),
      ]);
      return;
    }

    await client.roomPlayer.updateMany({
      where: { roomId },
      data: { isHost: false },
    });
    await client.roomPlayer.update({
      where: { id: targetPlayerId },
      data: { isHost: true, isReady: true },
    });
    await client.room.update({
      where: { id: roomId },
      data: { hostPlayerId: targetPlayerId },
    });
  }

  private async uniqueRoomCode(): Promise<string> {
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const value = generateRoomCode();
      const existing = await this.prisma.room.findUnique({ where: { code: value } });
      if (!existing) {
        return value;
      }
    }

    throw new Error('Could not generate room code.');
  }

  private isUniqueConstraintError(error: unknown): boolean {
    return (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: string }).code === 'P2002'
    );
  }
}

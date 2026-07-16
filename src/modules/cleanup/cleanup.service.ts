import { Injectable, Logger } from '@nestjs/common';
import { CronExpression } from '@nestjs/schedule';
import { Cron } from '@nestjs/schedule';
import { RoomState, RoomStatus } from '@/common/enums';
import { PrismaService } from '@/prisma/prisma.service';

@Injectable()
export class CleanupService {
  private readonly logger = new Logger(CleanupService.name);

  constructor(private readonly prisma: PrismaService) {}

  @Cron(CronExpression.EVERY_HOUR)
  async cleanupExpiredRooms(): Promise<void> {
    this.logger.log('Starting cleanup of expired rooms...');

    try {
      const now = new Date();

      // Find expired rooms. Do not hard-delete active rooms/games: a room TTL is not a
      // gameplay deadline, and room deletes cascade into all game data.
      const expiredRooms = await this.prisma.room.findMany({
        where: {
          expiresAt: {
            lt: now,
          },
        },
        select: {
          id: true,
          status: true,
          state: true,
          players: { select: { connected: true } },
          games: { select: { state: true } },
        },
      });

      const deletableRoomIds = expiredRooms
        .filter((room) => {
          const terminalRoom =
            [RoomStatus.CANCELLED, RoomStatus.FINISHED].includes(room.status as RoomStatus) ||
            [RoomState.CANCELLED, RoomState.GAME_OVER].includes(room.state as RoomState);
          const hasConnectedPlayers = room.players.some((player) => player.connected);
          const hasActiveGame = room.games.some(
            (game) => ![RoomState.CANCELLED, RoomState.GAME_OVER].includes(game.state as RoomState),
          );

          return terminalRoom && !hasConnectedPlayers && !hasActiveGame;
        })
        .map((room) => room.id);

      if (deletableRoomIds.length === 0) {
        this.logger.log('No safely deletable expired rooms found.');
        return;
      }

      this.logger.log(`Found ${deletableRoomIds.length} safely deletable expired rooms. Cleaning up...`);

      // Delete expired terminal rooms and their associated data.
      // Cascading deletes will handle: RoomPlayers, Games, etc.
      const deletedRooms = await this.prisma.room.deleteMany({
        where: {
          id: {
            in: deletableRoomIds,
          },
        },
      });

      this.logger.log(`Successfully cleaned up ${deletedRooms.count} expired rooms.`);
    } catch (error) {
      this.logger.error('Error during room cleanup:', error);
    }
  }

  @Cron(CronExpression.EVERY_DAY_AT_MIDNIGHT)
  async cleanupOldSessions(): Promise<void> {
    this.logger.log('Starting cleanup of old guest sessions...');

    try {
      const thirtyDaysAgo = new Date();
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

      // Delete sessions older than 30 days that have no active room players
      const deletedSessions = await this.prisma.guestSession.deleteMany({
        where: {
          createdAt: {
            lt: thirtyDaysAgo,
          },
          roomPlayers: {
            none: {},
          },
        },
      });

      this.logger.log(`Successfully cleaned up ${deletedSessions.count} old guest sessions.`);
    } catch (error) {
      this.logger.error('Error during session cleanup:', error);
    }
  }

  @Cron(CronExpression.EVERY_DAY_AT_MIDNIGHT)
  async cleanupRevokedTokens(): Promise<void> {
    this.logger.log('Starting cleanup of old revoked tokens...');

    try {
      const thirtyDaysAgo = new Date();
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

      // Delete revoked tokens older than 30 days
      const deletedTokens = await this.prisma.refreshToken.deleteMany({
        where: {
          revokedAt: {
            lt: thirtyDaysAgo,
          },
        },
      });

      this.logger.log(`Successfully cleaned up ${deletedTokens.count} old revoked tokens.`);
    } catch (error) {
      this.logger.error('Error during token cleanup:', error);
    }
  }
}

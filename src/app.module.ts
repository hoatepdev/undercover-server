import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './modules/auth/auth.module';
import { HealthModule } from './modules/health/health.module';
import { RoomsModule } from './modules/rooms/rooms.module';
import { GamesModule } from './modules/games/games.module';
import { WordPacksModule } from './modules/word-packs/word-packs.module';
import { RealtimeModule } from './modules/realtime/realtime.module';
import { CleanupModule } from './modules/cleanup/cleanup.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ThrottlerModule.forRoot([
      {
        ttl: 60000, // Time window in milliseconds (1 minute)
        limit: 100, // Maximum number of requests within the ttl window
      },
    ]),
    PrismaModule,
    AuthModule,
    HealthModule,
    RoomsModule,
    GamesModule,
    WordPacksModule,
    RealtimeModule,
    CleanupModule,
  ],
})
export class AppModule {}

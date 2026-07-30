import { Module } from '@nestjs/common';
import { AuthModule } from '@/modules/auth/auth.module';
import { GamesModule } from '@/modules/games/games.module';
import { RoomsModule } from '@/modules/rooms/rooms.module';
import { RealtimeGateway } from './realtime.gateway';
import { RealtimeRateLimitService } from './realtime-rate-limit.service';

@Module({ imports: [AuthModule, RoomsModule, GamesModule], providers: [RealtimeGateway, RealtimeRateLimitService] })
export class RealtimeModule {}

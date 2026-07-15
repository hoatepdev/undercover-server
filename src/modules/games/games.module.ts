import { Module } from '@nestjs/common';
import { AuthModule } from '@/modules/auth/auth.module';
import { RoomsModule } from '@/modules/rooms/rooms.module';
import { GamesController } from './games.controller';
import { GamesService } from './games.service';
import { RoleAssignmentService } from './domain/role-assignment.service';
import { StateTransitionService } from './domain/state-transition.service';
import { VotingService } from './domain/voting.service';
import { WinConditionService } from './domain/win-condition.service';
import { MrWhiteService } from './domain/mr-white.service';

@Module({
  imports: [AuthModule, RoomsModule],
  controllers: [GamesController],
  providers: [
    GamesService,
    RoleAssignmentService,
    StateTransitionService,
    VotingService,
    WinConditionService,
    MrWhiteService,
  ],
  exports: [GamesService],
})
export class GamesModule {}

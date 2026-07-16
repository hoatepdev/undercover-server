import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ThrottlerGuard } from '@nestjs/throttler';
import { CurrentSession, CurrentSession as Session } from '@/common/current-session.decorator';
import { JwtAuthGuard } from '@/modules/auth/jwt-auth.guard';
import { GamesService } from './games.service';
import { VoteDto } from './dto/vote.dto';
import { MrWhiteGuessDto } from './dto/mr-white-guess.dto';

@ApiTags('games')
@ApiBearerAuth()
@UseGuards(ThrottlerGuard, JwtAuthGuard)
@Controller('games')
export class GamesController {
  constructor(private readonly games: GamesService) {}

  @Post(':roomCode/start')
  start(@Param('roomCode') roomCode: string, @Session() session: CurrentSession) {
    return this.games.startGame(roomCode, session.guestSessionId);
  }

  @Post(':id/role-seen')
  roleSeen(@Param('id') id: string, @Session() session: CurrentSession) {
    return this.games.markRoleSeen(id, session.guestSessionId);
  }

  @Post(':id/turn-complete')
  turnComplete(@Param('id') id: string, @Session() session: CurrentSession) {
    return this.games.completeTurn(id, session.guestSessionId);
  }

  @Post(':id/vote')
  vote(@Param('id') id: string, @Body() dto: VoteDto, @Session() session: CurrentSession) {
    return this.games.vote(id, dto.targetPlayerId, session.guestSessionId);
  }

  @Post(':id/mr-white-guess')
  mrWhiteGuess(@Param('id') id: string, @Body() dto: MrWhiteGuessDto, @Session() session: CurrentSession) {
    return this.games.submitMrWhiteGuess(id, dto.guess, session.guestSessionId);
  }

  @Post(':id/advance')
  advance(@Param('id') id: string, @Session() session: CurrentSession) {
    return this.games.advanceGame(id, session.guestSessionId);
  }

  @Get(':id/result')
  result(@Param('id') id: string, @Session() session: CurrentSession) {
    return this.games.getPublicGameSnapshot(id, session.guestSessionId);
  }
}

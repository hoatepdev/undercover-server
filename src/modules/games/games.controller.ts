import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ThrottlerGuard } from '@nestjs/throttler';
import { CurrentSession, CurrentSession as Session } from '@/common/current-session.decorator';
import { JwtAuthGuard } from '@/modules/auth/jwt-auth.guard';
import { GamesService } from './games.service';
import { GameIdParamDto, StartGameParamDto } from './dto/game-param.dto';
import { VoteDto } from './dto/vote.dto';
import { MrWhiteGuessDto } from './dto/mr-white-guess.dto';

@ApiTags('games')
@ApiBearerAuth()
@UseGuards(ThrottlerGuard, JwtAuthGuard)
@Controller('games')
export class GamesController {
  constructor(private readonly games: GamesService) {}

  @Post(':roomCode/start')
  start(@Param() params: StartGameParamDto, @Session() session: CurrentSession) {
    return this.games.startGame(params.roomCode, session.guestSessionId);
  }

  @Post(':id/role-seen')
  roleSeen(@Param() params: GameIdParamDto, @Session() session: CurrentSession) {
    return this.games.markRoleSeen(params.id, session.guestSessionId);
  }

  @Post(':id/turn-complete')
  turnComplete(@Param() params: GameIdParamDto, @Session() session: CurrentSession) {
    return this.games.completeTurn(params.id, session.guestSessionId);
  }

  @Post(':id/vote')
  vote(@Param() params: GameIdParamDto, @Body() dto: VoteDto, @Session() session: CurrentSession) {
    return this.games.vote(params.id, dto.targetPlayerId, session.guestSessionId);
  }

  @Post(':id/mr-white-guess')
  mrWhiteGuess(@Param() params: GameIdParamDto, @Body() dto: MrWhiteGuessDto, @Session() session: CurrentSession) {
    return this.games.submitMrWhiteGuess(params.id, dto.guess, session.guestSessionId);
  }

  @Post(':id/advance')
  advance(@Param() params: GameIdParamDto, @Session() session: CurrentSession) {
    return this.games.advanceGame(params.id, session.guestSessionId);
  }

  @Get(':id/result')
  result(@Param() params: GameIdParamDto, @Session() session: CurrentSession) {
    return this.games.getPublicGameSnapshot(params.id, session.guestSessionId);
  }
}

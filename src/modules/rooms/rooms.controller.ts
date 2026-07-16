import { Body, Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ThrottlerGuard } from '@nestjs/throttler';
import { CurrentSession, CurrentSession as Session } from '@/common/current-session.decorator';
import { JwtAuthGuard } from '@/modules/auth/jwt-auth.guard';
import { RoomsService } from './rooms.service';
import { CreateRoomDto } from './dto/create-room.dto';
import { JoinRoomDto } from './dto/join-room.dto';
import { ReadyDto } from './dto/ready.dto';
import { UpdateRoomSettingsDto } from './dto/update-room-settings.dto';

@ApiTags('rooms')
@ApiBearerAuth()
@UseGuards(ThrottlerGuard, JwtAuthGuard)
@Controller('rooms')
export class RoomsController {
  constructor(private readonly roomsService: RoomsService) {}

  @Post()
  create(@Body() dto: CreateRoomDto, @Session() session: CurrentSession) {
    return this.roomsService.createRoom(dto, session.guestSessionId);
  }

  @Post('join')
  join(@Body() dto: JoinRoomDto, @Session() session: CurrentSession) {
    return this.roomsService.joinRoom(dto, session.guestSessionId);
  }

  @Get(':code')
  get(@Param('code') code: string, @Session() session: CurrentSession) {
    return this.roomsService.getRoomSnapshot(code, session.guestSessionId);
  }

  @Patch(':code/settings')
  updateSettings(@Param('code') code: string, @Body() dto: UpdateRoomSettingsDto, @Session() session: CurrentSession) {
    return this.roomsService.updateSettings(code, dto, session.guestSessionId);
  }

  @Post(':code/ready')
  ready(@Param('code') code: string, @Body() dto: ReadyDto, @Session() session: CurrentSession) {
    return this.roomsService.setReady(code, dto.ready, session.guestSessionId);
  }
}

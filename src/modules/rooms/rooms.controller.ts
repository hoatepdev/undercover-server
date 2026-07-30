import { Body, Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ThrottlerGuard } from '@nestjs/throttler';
import { CurrentSession, CurrentSession as Session } from '@/common/current-session.decorator';
import { JwtAuthGuard } from '@/modules/auth/jwt-auth.guard';
import { RoomsService } from './rooms.service';
import { CreateRoomDto } from './dto/create-room.dto';
import { JoinRoomDto } from './dto/join-room.dto';
import { ReadyDto } from './dto/ready.dto';
import { RoomCodeParamDto } from './dto/room-param.dto';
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
  get(@Param() params: RoomCodeParamDto, @Session() session: CurrentSession) {
    return this.roomsService.getRoomSnapshot(params.code, session.guestSessionId);
  }

  @Patch(':code/settings')
  updateSettings(@Param() params: RoomCodeParamDto, @Body() dto: UpdateRoomSettingsDto, @Session() session: CurrentSession) {
    return this.roomsService.updateSettings(params.code, dto, session.guestSessionId);
  }

  @Post(':code/ready')
  ready(@Param() params: RoomCodeParamDto, @Body() dto: ReadyDto, @Session() session: CurrentSession) {
    return this.roomsService.setReady(params.code, dto.ready, session.guestSessionId);
  }
}

import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ThrottlerGuard } from '@nestjs/throttler';
import { JwtAuthGuard } from '@/modules/auth/jwt-auth.guard';
import { AdminGuard } from '@/modules/auth/admin.guard';
import { WordPacksService } from './word-packs.service';
import { CreateWordPackDto } from './dto/create-word-pack.dto';
import { UpdateWordPackDto } from './dto/update-word-pack.dto';

@ApiTags('word-packs')
@Controller('word-packs')
@UseGuards(ThrottlerGuard)
export class WordPacksController {
  constructor(private readonly service: WordPacksService) {}

  @Get() list() {
    return this.service.list();
  }

  @Get(':id') get(@Param('id') id: string) {
    return this.service.get(id);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, AdminGuard)
  @Post() create(@Body() dto: CreateWordPackDto) {
    return this.service.create(dto);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, AdminGuard)
  @Patch(':id') update(@Param('id') id: string, @Body() dto: UpdateWordPackDto) {
    return this.service.update(id, dto);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, AdminGuard)
  @Delete(':id') remove(@Param('id') id: string) {
    return this.service.remove(id);
  }
}

import { Module } from '@nestjs/common';
import { AuthModule } from '@/modules/auth/auth.module';
import { WordPacksController } from './word-packs.controller';
import { WordPacksService } from './word-packs.service';

@Module({
  imports: [AuthModule],
  controllers: [WordPacksController],
  providers: [WordPacksService],
})
export class WordPacksModule {}

import { IsString, IsNotEmpty } from 'class-validator';

export class GameStartDto {
  @IsString()
  @IsNotEmpty()
  roomCode!: string;
}

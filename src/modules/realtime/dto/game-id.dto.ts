import { IsString, IsNotEmpty, IsUUID } from 'class-validator';

export class GameIdDto {
  @IsString()
  @IsNotEmpty()
  @IsUUID('4')
  gameId!: string;
}

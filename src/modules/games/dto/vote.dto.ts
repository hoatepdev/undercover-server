import { IsString, IsNotEmpty, IsUUID } from 'class-validator';

export class VoteDto {
  @IsString()
  @IsNotEmpty()
  @IsUUID('4')
  targetPlayerId!: string;
}

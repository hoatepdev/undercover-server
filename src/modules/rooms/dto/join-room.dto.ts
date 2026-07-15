import { IsString, Length, MaxLength } from 'class-validator';

export class JoinRoomDto {
  @IsString() @Length(6, 6) code!: string;
  @IsString() @MaxLength(40) playerName!: string;
}

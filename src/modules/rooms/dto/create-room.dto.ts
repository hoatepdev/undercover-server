import { Type } from 'class-transformer';
import { IsBoolean, IsEnum, IsInt, IsOptional, IsString, Max, Min, ValidateNested } from 'class-validator';
import { TiePolicy } from '@/common/enums';

export class RoomSettingsDto {
  @IsInt() @Min(1) civilianCount!: number;
  @IsInt() @Min(1) undercoverCount!: number;
  @IsBoolean() hasMrWhite!: boolean;
  @IsInt() @Min(10) @Max(300) discussionSeconds!: number;
  @IsInt() @Min(10) @Max(180) votingSeconds!: number;
  @IsInt() @Min(1) @Max(20) maxRounds!: number;
  @IsBoolean() randomizeFirstSpeaker!: boolean;
  @IsBoolean() revealEliminatedRole!: boolean;
  @IsBoolean() allowMrWhiteGuess!: boolean;
  @IsEnum(TiePolicy) tiePolicy!: TiePolicy;
  @IsOptional() @IsString() wordPackId?: string;
  @IsString() language!: string;
}

export class CreateRoomDto {
  @IsString() hostName!: string;
  @ValidateNested() @Type(() => RoomSettingsDto) settings!: RoomSettingsDto;
}

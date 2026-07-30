import { plainToInstance } from 'class-transformer';
import { IsString, validate } from 'class-validator';
import { IsRoomCode } from '@/common/validators/is-room-code.decorator';
import { GameIdParamDto, StartGameParamDto } from '@/modules/games/dto/game-param.dto';
import { VoteDto } from '@/modules/games/dto/vote.dto';
import { GameSyncDto } from '@/modules/realtime/dto/game-sync.dto';
import { GameVoteDto } from '@/modules/realtime/dto/game-vote.dto';
import { RoomUpdateSettingsDto } from '@/modules/realtime/dto/room-update-settings.dto';
import { JoinRoomDto } from '@/modules/rooms/dto/join-room.dto';
import { ReadyDto } from '@/modules/rooms/dto/ready.dto';
import { RoomCodeParamDto } from '@/modules/rooms/dto/room-param.dto';

const gameId = 'cm123456789012345678901';
const targetPlayerId = 'clxyzabc12345678901234';
const uuid = '550e8400-e29b-41d4-a716-446655440000';

class RoomCodeOnlyDto {
  @IsString()
  @IsRoomCode()
  code!: string;
}

function dto<T extends object>(Type: new () => T, values: Partial<T>): T {
  return Object.assign(new Type(), values);
}

describe('Prisma CUID validation', () => {
  it('validates shared room-code shape', async () => {
    await expect(validate(dto(RoomCodeOnlyDto, { code: 'AB12CD' }))).resolves.toHaveLength(0);
    await expect(validate(dto(RoomCodeOnlyDto, { code: 'ab12cd' }))).resolves.toHaveLength(1);
    await expect(validate(dto(RoomCodeOnlyDto, { code: 'ABC' }))).resolves.toHaveLength(1);
    await expect(validate(dto(RoomCodeOnlyDto, { code: 'AB-2CD' }))).resolves.toHaveLength(1);
  });

  it('normalizes and validates join room payloads', async () => {
    const valid = plainToInstance(JoinRoomDto, { code: ' ab12cd ', playerName: '  Lan  ' });
    const blankName = plainToInstance(JoinRoomDto, { code: 'AB12CD', playerName: '   ' });
    const invalidCode = plainToInstance(JoinRoomDto, { code: 'ABC', playerName: 'Lan' });

    await expect(validate(valid)).resolves.toHaveLength(0);
    expect(valid.code).toBe('AB12CD');
    expect(valid.playerName).toBe('Lan');
    await expect(validate(blankName)).resolves.toHaveLength(1);
    await expect(validate(invalidCode)).resolves.toHaveLength(1);
  });

  it('validates REST path param DTOs', async () => {
    const room = plainToInstance(RoomCodeParamDto, { code: ' ab12cd ' });
    const start = plainToInstance(StartGameParamDto, { roomCode: ' xy9z12 ' });

    await expect(validate(room)).resolves.toHaveLength(0);
    expect(room.code).toBe('AB12CD');
    await expect(validate(start)).resolves.toHaveLength(0);
    expect(start.roomCode).toBe('XY9Z12');
    await expect(validate(plainToInstance(RoomCodeParamDto, { code: 'abc' }))).resolves.toHaveLength(1);
    await expect(validate(dto(GameIdParamDto, { id: gameId }))).resolves.toHaveLength(0);
    await expect(validate(dto(GameIdParamDto, { id: uuid }))).resolves.toHaveLength(1);
  });

  it('accepts CUID-backed REST vote player IDs', async () => {
    const errors = await validate(dto(VoteDto, { targetPlayerId }));

    expect(errors).toHaveLength(0);
  });

  it('rejects UUIDs and short strings for REST vote player IDs', async () => {
    await expect(validate(dto(VoteDto, { targetPlayerId: uuid }))).resolves.toHaveLength(1);
    await expect(validate(dto(VoteDto, { targetPlayerId: 'abc' }))).resolves.toHaveLength(1);
  });

  it('accepts CUID-backed realtime vote IDs', async () => {
    const errors = await validate(dto(GameVoteDto, { gameId, targetPlayerId }));

    expect(errors).toHaveLength(0);
  });

  it('validates game sync targets and IDs', async () => {
    const roomSync = plainToInstance(GameSyncDto, { roomCode: ' ab12cd ' });

    await expect(validate(roomSync)).resolves.toHaveLength(0);
    expect(roomSync.roomCode).toBe('AB12CD');
    await expect(validate(dto(GameSyncDto, { gameId }))).resolves.toHaveLength(0);
    await expect(validate(dto(GameSyncDto, { gameId: uuid }))).resolves.toHaveLength(1);
    await expect(validate(dto(GameSyncDto, {}))).resolves.toHaveLength(1);
    await expect(validate(dto(GameSyncDto, { roomCode: 'ABC' }))).resolves.toHaveLength(1);
  });

  it('validates realtime room settings with nested room setting rules', async () => {
    const valid = plainToInstance(RoomUpdateSettingsDto, {
      roomCode: 'AB12CD',
      settings: { civilianCount: 3, tiePolicy: 'REVOTE' },
    });
    const invalid = plainToInstance(RoomUpdateSettingsDto, {
      roomCode: 'AB12CD',
      settings: { discussionSeconds: 5, tiePolicy: 'INVALID' },
    });

    await expect(validate(valid)).resolves.toHaveLength(0);
    const errors = await validate(invalid);
    expect(errors).toHaveLength(1);
    expect(JSON.stringify(errors[0].children)).toContain('discussionSeconds');
    expect(JSON.stringify(errors[0].children)).toContain('tiePolicy');
  });

  it('requires REST ready payloads to be boolean', async () => {
    await expect(validate(dto(ReadyDto, { ready: true }))).resolves.toHaveLength(0);
    await expect(validate(dto(ReadyDto, { ready: false }))).resolves.toHaveLength(0);
    await expect(validate(dto(ReadyDto, { ready: 'false' as never }))).resolves.toHaveLength(1);
    await expect(validate(dto(ReadyDto, {}))).resolves.toHaveLength(1);
  });
});

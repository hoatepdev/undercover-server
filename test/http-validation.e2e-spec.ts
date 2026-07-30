import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import * as request from 'supertest';
import { JwtAuthGuard } from '@/modules/auth/jwt-auth.guard';
import { GamesController } from '@/modules/games/games.controller';
import { GamesService } from '@/modules/games/games.service';
import { RoomsController } from '@/modules/rooms/rooms.controller';
import { RoomsService } from '@/modules/rooms/rooms.service';

const guestSessionId = 'session-test';
const gameId = 'cm123456789012345678901';
const playerId = 'clxyzabc12345678901234';
const uuid = '550e8400-e29b-41d4-a716-446655440000';

describe('HTTP boundary validation (e2e)', () => {
  let app: INestApplication | undefined;
  let rooms: { getRoomSnapshot: jest.Mock };
  let games: { markRoleSeen: jest.Mock; vote: jest.Mock };

  beforeAll(async () => {
    rooms = {
      getRoomSnapshot: jest.fn().mockResolvedValue({ code: 'AB12CD' }),
    };
    games = {
      markRoleSeen: jest.fn().mockResolvedValue({ id: gameId }),
      vote: jest.fn().mockResolvedValue({ id: gameId }),
    };

    const moduleRef = await Test.createTestingModule({
      controllers: [RoomsController, GamesController],
      providers: [
        { provide: RoomsService, useValue: rooms },
        { provide: GamesService, useValue: games },
      ],
    })
      .overrideGuard(ThrottlerGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: () => true })
      .compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  it('normalizes valid room-code params before calling room services', async () => {
    if (!app) throw new Error('Nest application was not initialized.');

    await request(app.getHttpServer())
      .get('/api/rooms/ab12cd')
      .set('x-guest-session-id', guestSessionId)
      .expect(200);

    expect(rooms.getRoomSnapshot).toHaveBeenCalledWith('AB12CD', guestSessionId);
  });

  it('rejects malformed room-code params before room services run', async () => {
    if (!app) throw new Error('Nest application was not initialized.');

    await request(app.getHttpServer())
      .get('/api/rooms/abc')
      .set('x-guest-session-id', guestSessionId)
      .expect(400);

    expect(rooms.getRoomSnapshot).not.toHaveBeenCalled();
  });

  it('rejects malformed game-id params before game services run', async () => {
    if (!app) throw new Error('Nest application was not initialized.');

    await request(app.getHttpServer())
      .post(`/api/games/${uuid}/role-seen`)
      .set('x-guest-session-id', guestSessionId)
      .expect(400);

    expect(games.markRoleSeen).not.toHaveBeenCalled();
  });

  it('rejects invalid game IDs on vote routes before game services run', async () => {
    if (!app) throw new Error('Nest application was not initialized.');

    await request(app.getHttpServer())
      .post('/api/games/not-a-cuid/vote')
      .set('x-guest-session-id', guestSessionId)
      .send({ targetPlayerId: playerId })
      .expect(400);

    expect(games.vote).not.toHaveBeenCalled();
  });
});

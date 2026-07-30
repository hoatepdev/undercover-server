# Undercover Server

Backend authoritative server cho game Undercover realtime. Server chịu trách nhiệm xác thực guest session, tạo phòng, đồng bộ lobby/game bằng Socket.IO, phân vai, xử lý bỏ phiếu, Mr. White guess và lưu lịch sử bằng PostgreSQL.

## Screenshots placeholder

- Lobby realtime: `docs/screenshots/lobby.png`
- Role reveal: `docs/screenshots/role-reveal.png`
- Vote result: `docs/screenshots/vote-result.png`

## Công nghệ

- Node.js + TypeScript strict
- NestJS
- Socket.IO
- PostgreSQL
- Prisma ORM
- Redis trong Docker Compose, chuẩn bị cho presence/pub-sub/rate-limit nâng cao
- JWT
- Swagger
- class-validator
- Jest + Supertest
- Docker Compose
- ESLint + Prettier + Husky + lint-staged

## Yêu cầu môi trường

- Node.js 22+
- npm 10+
- Docker Desktop hoặc Docker Engine

## Cài đặt

```bash
cp .env.example .env
npm install
docker compose up -d postgres redis
npx prisma migrate dev
npm run seed
npm run start:dev
```

## Biến môi trường

Xem [.env.example](.env.example).

## Scripts

- `npm run start:dev`: chạy NestJS dev watch
- `npm run lint`: ESLint
- `npm run typecheck`: TypeScript no emit
- `npm run test`: Jest unit/integration tests
- `npm run test:e2e`: Supertest E2E
- `npm run build`: Prisma generate + Nest build
- `npm run seed`: seed word packs tiếng Việt
- `npm run prisma:generate`: generate Prisma client

## Swagger

- `http://localhost:9011/api/docs`

## REST API

### Auth

- `POST /api/auth/guest`
- `POST /api/auth/refresh`

### Rooms

- `POST /api/rooms`
- `POST /api/rooms/join`
- `GET /api/rooms/:code`
- `PATCH /api/rooms/:code/settings`
- `POST /api/rooms/:code/ready`

### Games

- `POST /api/games/:roomCode/start`
- `POST /api/games/:id/role-seen`
- `POST /api/games/:id/turn-complete`
- `POST /api/games/:id/vote`
- `POST /api/games/:id/mr-white-guess`
- `GET /api/games/:id/result`

### Word packs

- `GET /api/word-packs`
- `GET /api/word-packs/:id`
- `POST /api/word-packs`
- `PATCH /api/word-packs/:id`
- `DELETE /api/word-packs/:id`

### Health

- `GET /api/health`
- `GET /api/health/ready`

## Socket.IO events

### Client gửi

- `room:create`
- `room:join`
- `room:leave`
- `room:ready`
- `room:update-settings`
- `room:kick-player`
- `room:transfer-host`
- `game:start`
- `game:role-seen`
- `game:turn-complete`
- `game:vote`
- `game:mr-white-guess`
- `game:play-again`
- `game:sync`

### Server gửi

- `room:created`
- `room:updated`
- `room:player-joined`
- `room:player-left`
- `room:presence`
- `room:error`
- `game:started`
- `game:private-role`
- `game:state-updated`
- `game:turn-updated`
- `game:vote-progress`
- `game:vote-result`
- `game:player-eliminated`
- `game:mr-white-guess-required`
- `game:finished`
- `game:sync-result`

## Presence và reconnect hiện tại

MVP hiện hỗ trợ presence cơ bản qua Socket.IO:

- Khi socket connect thành công, server set `RoomPlayer.connected = true` cho guest session liên quan.
- Khi socket disconnect, server set `RoomPlayer.connected = false` và ghi `disconnectedAt`.
- Server emit `room:presence` và `room:updated` cho các room liên quan.
- Snapshot room được gửi riêng cho từng socket để `viewerPlayerId` đúng với từng client.

Redis hiện có trong Compose để chuẩn bị cho reconnect timeout, socket mapping và pub/sub nâng cao, nhưng bản hiện tại chưa triển khai adapter Redis đầy đủ.

## State machine

```text
WAITING
CONFIGURING
REVEALING_ROLES
DISCUSSING
VOTING
VOTE_RESULT
MR_WHITE_GUESS
ROUND_END
GAME_OVER
CANCELLED
```

Các transition chính đi qua game/domain services. Gateway chỉ xác thực event, gọi service và broadcast snapshot.

## Database

- Prisma schema: [prisma/schema.prisma](prisma/schema.prisma)
- Initial SQL migration: [prisma/migrations/000001_init/migration.sql](prisma/migrations/000001_init/migration.sql)
- Seed data: [prisma/seed.ts](prisma/seed.ts)

### Database diagram tóm tắt

```text
GuestSession 1-n RoomPlayer n-1 Room
Room 1-n Game
Game 1-n GamePlayer n-1 RoomPlayer
Game 1-n GameRound 1-n PlayerTurn
Game 1-n Vote
WordPack 1-n WordPair
Game 1-n GameEvent
GuestSession 1-n RefreshToken
```

## Seed word packs

Seed gồm 10 chủ đề, mỗi chủ đề 20 cặp từ tiếng Việt:

- Đồ ăn
- Địa điểm
- Nghề nghiệp
- Động vật
- Công nghệ
- Phương tiện
- Trường học
- Bệnh viện
- Giải trí
- Đời sống Việt Nam

Chạy seed:

```bash
npm run seed
```

## Docker

Chạy PostgreSQL và Redis để phát triển:

```bash
docker compose up -d postgres redis
```

Build và chạy cả server profile:

```bash
docker compose --profile dev up --build
```

## Kiến trúc thư mục

```text
src/
├── app.module.ts
├── main.ts
├── common/
├── modules/
│   ├── auth/
│   ├── games/
│   │   └── domain/
│   ├── health/
│   ├── realtime/
│   ├── rooms/
│   └── word-packs/
└── prisma/
```

## Luồng game online

1. Client tạo guest session.
2. Host tạo room.
3. Players join bằng mã phòng.
4. Host chỉnh settings và chờ tất cả ready.
5. Host start game.
6. Server phân vai và chọn cặp từ.
7. Server emit `game:private-role` riêng cho từng socket.
8. Players xác nhận đã xem vai.
9. Server chuyển qua discussion.
10. Players hoàn thành lượt mô tả.
11. Server chuyển qua voting.
12. Server validate vote, tính vote result, loại người chơi.
13. Server kiểm tra Mr. White guess và win condition.
14. Game over hoặc sang round tiếp theo.
15. Host có thể `game:play-again` để quay lại lobby/config.

## Troubleshooting

- Nếu Prisma báo thiếu `DATABASE_URL`, kiểm tra `.env` và đảm bảo đang chạy lệnh trong `undercover-server`.
- Nếu Playwright hoặc Jest lỗi sau khi cài mới, chạy lại `npm install` và `npm run prisma:generate`.
- Nếu lobby không cập nhật, kiểm tra access token trong Socket.IO auth và URL `CLIENT_URL`.
- Không log token, secret word hoặc private role trong production.

docker compose pull || true
docker compose up -d --build postgres redis
docker compose run --rm server npx prisma migrate deploy
docker compose up -d --build server

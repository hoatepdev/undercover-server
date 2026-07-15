import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '@/prisma/prisma.service';

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  guestSessionId: string;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  async createGuest(displayName?: string): Promise<TokenPair> {
    const guestSession = await this.prisma.guestSession.create({
      data: { displayName: displayName ?? 'Khách', sessionKey: randomUUID() },
    });
    return this.issueTokens(guestSession.id);
  }

  async refresh(refreshToken: string): Promise<TokenPair> {
    const payload = await this.jwt.verifyAsync<{ sub: string; typ: string; jti: string }>(refreshToken, {
      secret: this.config.getOrThrow<string>('JWT_REFRESH_SECRET'),
    });

    // Verify token type and DB record
    if (payload.typ !== 'refresh') {
      throw new Error('Invalid token type');
    }

    // Verify session exists
    const session = await this.prisma.guestSession.findUnique({
      where: { id: payload.sub },
    });
    if (!session) {
      throw new Error('Session not found');
    }

    // Verify token exists and is not revoked
    const tokenRecord = await this.prisma.refreshToken.findUnique({
      where: { tokenId: payload.jti },
    });
    if (!tokenRecord || tokenRecord.revokedAt !== null || tokenRecord.guestSessionId !== payload.sub) {
      throw new Error('Invalid or revoked refresh token');
    }

    // Revoke old token and issue new tokens
    await this.prisma.refreshToken.update({
      where: { tokenId: payload.jti },
      data: { revokedAt: new Date() },
    });

    return this.issueTokens(payload.sub);
  }

  async logout(guestSessionId: string): Promise<void> {
    // Revoke all refresh tokens for this session
    await this.prisma.refreshToken.updateMany({
      where: { guestSessionId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  private async issueTokens(guestSessionId: string): Promise<TokenPair> {
    const tokenId = randomUUID();
    const accessToken = await this.jwt.signAsync(
      { sub: guestSessionId, typ: 'access' },
      {
        secret: this.config.getOrThrow<string>('JWT_ACCESS_SECRET'),
        expiresIn: this.config.get<string>('JWT_ACCESS_EXPIRES_IN', '15m'),
      },
    );
    const refreshToken = await this.jwt.signAsync(
      { sub: guestSessionId, typ: 'refresh', jti: tokenId },
      {
        secret: this.config.getOrThrow<string>('JWT_REFRESH_SECRET'),
        expiresIn: this.config.get<string>('JWT_REFRESH_EXPIRES_IN', '30d'),
      },
    );
    await this.prisma.refreshToken.create({ data: { guestSessionId, tokenId } });
    return { accessToken, refreshToken, guestSessionId };
  }
}

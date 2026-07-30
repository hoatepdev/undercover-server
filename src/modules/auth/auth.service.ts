import { HttpStatus, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { AppError } from '@/common/app-error';
import { AppErrorCode } from '@/common/enums';
import { PrismaService } from '@/prisma/prisma.service';

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  guestSessionId: string;
}

export interface VerifiedAccessToken {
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
    const tokenId = randomUUID();
    const guestSession = await this.prisma.guestSession.create({
      data: {
        displayName: displayName ?? 'Khách',
        sessionKey: randomUUID(),
        refreshTokens: { create: { tokenId } },
      },
    });
    return this.signTokens(guestSession.id, tokenId);
  }

  async verifyAccessToken(token: string): Promise<VerifiedAccessToken> {
    try {
      const payload = await this.jwt.verifyAsync<{ sub?: string; typ?: string }>(token, {
        secret: this.config.getOrThrow<string>('JWT_ACCESS_SECRET'),
      });

      if (!payload.sub || payload.typ !== 'access') {
        throw new UnauthorizedException('Invalid token type. Expected access token.');
      }

      const session = await this.prisma.guestSession.findUnique({
        where: { id: payload.sub },
        select: { id: true },
      });

      if (!session) {
        throw new UnauthorizedException('Session not found. Please login again.');
      }

      return { guestSessionId: payload.sub };
    } catch (error) {
      if (error instanceof UnauthorizedException) {
        throw error;
      }
      if (error instanceof Error && error.name === 'TokenExpiredError') {
        throw new UnauthorizedException('Access token expired. Please refresh your token.');
      }
      if (error instanceof Error && error.name === 'JsonWebTokenError') {
        throw new UnauthorizedException('Invalid token.');
      }
      throw new UnauthorizedException('Authentication failed.');
    }
  }

  async assertSessionActive(guestSessionId: string): Promise<void> {
    const session = await this.prisma.guestSession.findUnique({
      where: { id: guestSessionId },
      select: { id: true },
    });

    if (!session) {
      throw new AppError(
        AppErrorCode.SESSION_EXPIRED,
        'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
        HttpStatus.UNAUTHORIZED,
      );
    }
  }

  async refresh(refreshToken: string): Promise<TokenPair> {
    try {
      const payload = await this.jwt.verifyAsync<{ sub: string; typ: string; jti: string }>(refreshToken, {
        secret: this.config.getOrThrow<string>('JWT_REFRESH_SECRET'),
      });

      if (payload.typ !== 'refresh') {
        throw new UnauthorizedException('Invalid token type');
      }

      const nextTokenId = randomUUID();
      const tokens = await this.signTokens(payload.sub, nextTokenId);

      await this.prisma.withAdvisoryTransactionLock(`refresh:${payload.jti}`, async (tx) => {
        const session = await tx.guestSession.findUnique({
          where: { id: payload.sub },
          select: { id: true },
        });
        if (!session) {
          throw new UnauthorizedException('Session not found');
        }

        const updated = await tx.refreshToken.updateMany({
          where: {
            tokenId: payload.jti,
            guestSessionId: payload.sub,
            revokedAt: null,
          },
          data: { revokedAt: new Date() },
        });

        if (updated.count !== 1) {
          throw new UnauthorizedException('Invalid or revoked refresh token');
        }

        await tx.refreshToken.create({ data: { guestSessionId: payload.sub, tokenId: nextTokenId } });
      });

      return tokens;
    } catch (error) {
      if (error instanceof UnauthorizedException) {
        throw error;
      }
      if (error instanceof Error && error.name === 'TokenExpiredError') {
        throw new UnauthorizedException('Refresh token expired. Please login again.');
      }
      if (error instanceof Error && error.name === 'JsonWebTokenError') {
        throw new UnauthorizedException('Invalid refresh token.');
      }
      throw new UnauthorizedException('Refresh failed.');
    }
  }

  async logout(guestSessionId: string): Promise<void> {
    // Revoke all refresh tokens for this session
    await this.prisma.refreshToken.updateMany({
      where: { guestSessionId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  private async signTokens(guestSessionId: string, tokenId: string): Promise<TokenPair> {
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
    return { accessToken, refreshToken, guestSessionId };
  }
}

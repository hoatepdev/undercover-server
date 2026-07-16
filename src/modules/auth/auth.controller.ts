import { Body, Controller, Post, Req, Res, UnauthorizedException, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { ThrottlerGuard } from '@nestjs/throttler';
import { Request, Response } from 'express';
import { AuthService } from './auth.service';
import { GuestAuthDto } from './dto/guest-auth.dto';
import { JwtAuthGuard } from './jwt-auth.guard';

@ApiTags('auth')
@Controller('auth')
@UseGuards(ThrottlerGuard)
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('guest')
  async guest(@Body() dto: GuestAuthDto, @Res({ passthrough: true }) response: Response) {
    const tokens = await this.authService.createGuest(dto.displayName);
    this.setRefreshCookie(response, tokens.refreshToken);
    return { accessToken: tokens.accessToken, guestSessionId: tokens.guestSessionId };
  }

  @Post('refresh')
  async refresh(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    const refreshToken = request.cookies?.refreshToken as string | undefined;
    if (!refreshToken) throw new UnauthorizedException('Missing refresh token.');
    const tokens = await this.authService.refresh(refreshToken);
    this.setRefreshCookie(response, tokens.refreshToken);
    return { accessToken: tokens.accessToken, guestSessionId: tokens.guestSessionId };
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post('logout')
  async logout(
    @Req() request: Request & { user?: { guestSessionId: string } },
    @Res({ passthrough: true }) response: Response,
  ) {
    const guestSessionId = request.user?.guestSessionId;
    if (!guestSessionId) throw new UnauthorizedException('Missing session.');
    await this.authService.logout(guestSessionId);

    // Clear refresh cookie
    response.clearCookie('refreshToken', {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/api/auth/refresh',
    });

    return { message: 'Logged out successfully' };
  }

  private setRefreshCookie(response: Response, token: string): void {
    response.cookie('refreshToken', token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/api/auth/refresh',
    });
  }
}

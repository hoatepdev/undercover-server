import { CanActivate, ExecutionContext, Injectable, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '@/prisma/prisma.service';

@Injectable()
export class AdminGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<{ user?: { guestSessionId: string } }>();

    if (!request.user?.guestSessionId) {
      throw new ForbiddenException('Authentication required.');
    }

    const session = await this.prisma.guestSession.findUnique({
      where: { id: request.user.guestSessionId },
      select: { isAdmin: true },
    });

    if (!session) {
      throw new ForbiddenException('Session not found.');
    }

    if (!session.isAdmin) {
      throw new ForbiddenException('Admin access required.');
    }

    return true;
  }
}

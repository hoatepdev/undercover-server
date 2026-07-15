import { createParamDecorator, ExecutionContext } from '@nestjs/common';

export interface CurrentSession {
  guestSessionId: string;
}

export const CurrentSession = createParamDecorator((_: unknown, ctx: ExecutionContext): CurrentSession => {
  const request = ctx.switchToHttp().getRequest<{
    user?: CurrentSession;
    headers: Record<string, string | undefined>;
  }>();

  return request.user ?? {
    guestSessionId: request.headers['x-guest-session-id'] ?? '',
  };
});

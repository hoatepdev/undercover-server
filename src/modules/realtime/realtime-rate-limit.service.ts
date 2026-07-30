import { HttpStatus, Injectable } from '@nestjs/common';
import { AppError } from '@/common/app-error';
import { AppErrorCode } from '@/common/enums';

interface RateLimitPolicy {
  limit: number;
  windowMs: number;
}

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

const SYNC_ACTIONS = new Set(['room:sync', 'game:sync']);
const LIGHT_ACTIONS = new Set(['room:ready', 'game:role-seen', 'game:turn-complete']);

const SYNC_POLICY: RateLimitPolicy = { limit: 10, windowMs: 5_000 };
const LIGHT_POLICY: RateLimitPolicy = { limit: 5, windowMs: 5_000 };
const MUTATION_POLICY: RateLimitPolicy = { limit: 3, windowMs: 10_000 };

@Injectable()
export class RealtimeRateLimitService {
  private readonly buckets = new Map<string, RateLimitBucket>();

  assertAllowed(guestSessionId: string, action: string): void {
    const policy = this.policyFor(action);
    const key = `${guestSessionId}:${action}`;
    const now = Date.now();
    const bucket = this.buckets.get(key);

    if (!bucket || bucket.resetAt <= now) {
      this.buckets.set(key, { count: 1, resetAt: now + policy.windowMs });
      return;
    }

    if (bucket.count >= policy.limit) {
      throw new AppError(
        AppErrorCode.RATE_LIMITED,
        'Bạn thao tác quá nhanh. Vui lòng thử lại sau.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    bucket.count += 1;
  }

  clear(): void {
    this.buckets.clear();
  }

  private policyFor(action: string): RateLimitPolicy {
    if (SYNC_ACTIONS.has(action)) return SYNC_POLICY;
    if (LIGHT_ACTIONS.has(action)) return LIGHT_POLICY;
    return MUTATION_POLICY;
  }
}

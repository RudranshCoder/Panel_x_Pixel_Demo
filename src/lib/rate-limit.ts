export type RateLimitDecision = {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
  resetAt: number;
};

export const REFERENCE_RATE_LIMIT = 20;
export const REFERENCE_RATE_WINDOW_MS = 60_000;

export function createRateLimiter(options: { limit: number; windowMs: number; now?: () => number }) {
  const { limit, windowMs, now = () => Date.now() } = options;
  const buckets = new Map<string, { count: number; resetAt: number }>();

  return {
    check(key: string): RateLimitDecision {
      const time = now();
      if (buckets.size > 1000) {
        for (const [bucketKey, bucket] of buckets) {
          if (bucket.resetAt <= time) buckets.delete(bucketKey);
        }
      }
      let bucket = buckets.get(key);
      if (!bucket || bucket.resetAt <= time) {
        bucket = { count: 0, resetAt: time + windowMs };
        buckets.set(key, bucket);
      }
      bucket.count += 1;
      const allowed = bucket.count <= limit;
      return {
        allowed,
        remaining: Math.max(0, limit - bucket.count),
        retryAfterSeconds: allowed ? 0 : Math.max(1, Math.ceil((bucket.resetAt - time) / 1000)),
        resetAt: bucket.resetAt,
      };
    },
    reset() {
      buckets.clear();
    },
  };
}

export const referenceRateLimiter = createRateLimiter({
  limit: REFERENCE_RATE_LIMIT,
  windowMs: REFERENCE_RATE_WINDOW_MS,
});

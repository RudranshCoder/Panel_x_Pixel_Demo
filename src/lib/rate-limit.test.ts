import { describe, expect, it } from "vitest";
import { createRateLimiter } from "@/lib/rate-limit";

describe("rate limiter", () => {
  it("allows requests up to the limit and reports when to retry", () => {
    const now = 1_000;
    const limiter = createRateLimiter({ limit: 2, windowMs: 10_000, now: () => now });
    expect(limiter.check("a")).toMatchObject({ allowed: true, remaining: 1 });
    expect(limiter.check("a")).toMatchObject({ allowed: true, remaining: 0 });
    expect(limiter.check("a")).toMatchObject({ allowed: false, remaining: 0, retryAfterSeconds: 10 });
    expect(limiter.check("b")).toMatchObject({ allowed: true, remaining: 1 });
  });

  it("starts a new window after the old one ends", () => {
    let now = 1_000;
    const limiter = createRateLimiter({ limit: 1, windowMs: 10_000, now: () => now });
    expect(limiter.check("a").allowed).toBe(true);
    expect(limiter.check("a").allowed).toBe(false);
    now = 11_000;
    expect(limiter.check("a").allowed).toBe(true);
  });

  it("clears all buckets on reset", () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 10_000 });
    expect(limiter.check("a").allowed).toBe(true);
    expect(limiter.check("a").allowed).toBe(false);
    limiter.reset();
    expect(limiter.check("a").allowed).toBe(true);
  });
});

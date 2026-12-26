import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/reference/route";
import { anilistErrorMessages, clearAniListCache } from "@/lib/metadata";
import { REFERENCE_RATE_LIMIT, referenceRateLimiter } from "@/lib/rate-limit";

beforeEach(() => {
  referenceRateLimiter.reset();
  clearAniListCache();
});

afterEach(() => {
  vi.unstubAllGlobals();
  referenceRateLimiter.reset();
  clearAniListCache();
});

describe("reference route", () => {
  it("rejects invalid lookup input before asking AniList", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const missingTitle = await GET(new NextRequest("http://localhost/api/reference?title=&type=anime"));
    expect(missingTitle.status).toBe(400);
    expect(await missingTitle.json()).toEqual({ ok: false, code: "invalid_request", error: "Enter a title to look up." });

    const longTitle = await GET(new NextRequest(`http://localhost/api/reference?title=${"A".repeat(121)}&type=anime`));
    expect(longTitle.status).toBe(400);
    expect((await longTitle.json()).error).toContain("too long");

    const missingType = await GET(new NextRequest("http://localhost/api/reference?title=Solo%20Leveling"));
    expect(missingType.status).toBe(400);
    expect((await missingType.json()).error).toBe("Media type must be anime, manga, manhwa or manhua.");

    const badType = await GET(new NextRequest("http://localhost/api/reference?title=Solo%20Leveling&type=novel"));
    expect(badType.status).toBe(400);
    expect((await badType.json()).error).toBe("Media type must be anime, manga, manhwa or manhua.");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns the manhwa record for a Solo Leveling manhwa lookup when AniList is unavailable", async () => {
    const fetchMock = vi.fn(async () => { throw new Error("offline"); });
    vi.stubGlobal("fetch", fetchMock);
    const response = await GET(new NextRequest("http://localhost/api/reference?title=Solo%20Leveling&type=manhwa"));
    expect(response.status).toBe(200);
    const payload = await response.json();
    expect(payload.ok).toBe(true);
    expect(payload.source).toBe("local");
    expect(payload.reason).toBe("unavailable");
    expect(payload.reference.type).toBe("manhwa");
    expect(payload.reference.format).toBe("Webtoon");
    expect(payload.reference.total).toBe(179);
    expect(payload.reference.year).toBe(2018);
    expect(payload.reference.seasons).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("returns a clear 504 error when AniList times out and no local title exists", async () => {
    const fetchMock = vi.fn(async () => {
      const error = new Error("The operation timed out.");
      error.name = "TimeoutError";
      throw error;
    });
    vi.stubGlobal("fetch", fetchMock);
    const response = await GET(new NextRequest("http://localhost/api/reference?title=Zzz%20Unknown%20Saga%2042&type=anime"));
    expect(response.status).toBe(504);
    const payload = await response.json();
    expect(payload).toEqual({ ok: false, code: "lookup_timeout", error: anilistErrorMessages.timeout });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("returns a clear 502 error after failed server responses and no local match", async () => {
    const fetchMock = vi.fn(async () => new Response("error", { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);
    const response = await GET(new NextRequest("http://localhost/api/reference?title=Zzz%20Unknown%20Saga%2042&type=anime"));
    expect(response.status).toBe(502);
    const payload = await response.json();
    expect(payload).toEqual({ ok: false, code: "lookup_unavailable", error: anilistErrorMessages.unavailable });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("returns a clear 429 error when AniList rate limits the lookup and no local match exists", async () => {
    const fetchMock = vi.fn(async () => new Response("rate limited", { status: 429 }));
    vi.stubGlobal("fetch", fetchMock);
    const response = await GET(new NextRequest("http://localhost/api/reference?title=Zzz%20Unknown%20Saga%2042&type=anime"));
    expect(response.status).toBe(429);
    const payload = await response.json();
    expect(payload).toEqual({ ok: false, code: "lookup_rate_limited", error: anilistErrorMessages.rate_limited });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("returns 404 only when AniList has no match and no local record exists", async () => {
    const fetchMock = vi.fn(async () => new Response("not found", { status: 404 }));
    vi.stubGlobal("fetch", fetchMock);
    const response = await GET(new NextRequest("http://localhost/api/reference?title=Zzz%20Unknown%20Saga%2042&type=anime"));
    expect(response.status).toBe(404);
    const payload = await response.json();
    expect(payload.ok).toBe(false);
    expect(payload.code).toBe("not_found");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("limits lookup requests per client and returns Retry-After", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ data: { Media: null } }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    for (let i = 0; i < REFERENCE_RATE_LIMIT; i += 1) {
      const response = await GET(new NextRequest(`http://localhost/api/reference?title=Zzz%20missing%20${i}&type=anime`));
      expect(response.status).toBe(404);
    }
    const blocked = await GET(new NextRequest("http://localhost/api/reference?title=Zzz%20missing%20blocked&type=anime"));
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("Retry-After")).toMatch(/^\d+$/);
    const payload = await blocked.json();
    expect(payload.ok).toBe(false);
    expect(payload.code).toBe("rate_limited");
    expect(payload.error).toContain("Too many lookup requests");
    expect(fetchMock).toHaveBeenCalledTimes(REFERENCE_RATE_LIMIT);
  });
});

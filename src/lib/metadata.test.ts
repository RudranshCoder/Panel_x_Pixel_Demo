import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Entry } from "@/types/library";
import { clearAniListCache, fetchAniListReference, isValidReferencePayload, localReference, mapAniListMedia, parseLookupRequest } from "@/lib/metadata";
import { baseEntry } from "@/lib/test-helpers";

function catalog(overrides: Partial<Entry> = {}): Entry[] {
  return [
    baseEntry({ id: "anime-solo", title: "Solo Leveling", type: "anime", total: 13, seasons: 2, status: "in_progress", progress: 1 }),
    baseEntry({ id: "manga-frieren", title: "Frieren: Beyond Journey's End", type: "manga", total: 140, volumes: 14, status: "in_progress", progress: 10, seasons: undefined }),
    baseEntry({ id: "manhwa-solo", title: "Solo Leveling", type: "manhwa", total: 200, volumes: 14, status: "in_progress", progress: 10, seasons: undefined }),
    baseEntry({ id: "manhua-solo", title: "Solo Leveling: Ragnarok", type: "manhua", total: 100, status: "in_progress", progress: 5, seasons: undefined }),
    { ...baseEntry({ id: "manhwa-cover", title: "Cover Test", type: "manhwa", total: 10, status: "in_progress", progress: 1, seasons: undefined }), ...overrides },
  ];
}

describe("local catalog lookup", () => {
  it("filters by type before matching a title", () => {
    const entries = catalog();
    const manhwa = localReference("Solo Leveling", "manhwa", entries);
    expect(manhwa?.type).toBe("manhwa");
    expect(manhwa?.total).toBe(200);
    expect(manhwa?.volumes).toBe(14);
    expect(manhwa?.seasons).toBeUndefined();

    const anime = localReference("Solo Leveling", "anime", entries);
    expect(anime?.type).toBe("anime");
    expect(anime?.total).toBe(13);
    expect(anime?.seasons).toBe(2);
  });

  it("returns nothing when the type has no match, even if another type does", () => {
    const entries = catalog();
    expect(localReference("Solo Leveling", "manga", entries)).toBeNull();
    expect(localReference("Solo Leveling", "manhua", entries)?.title).toBe("Solo Leveling: Ragnarok");
    expect(localReference("Frieren", "manga", entries)?.title).toBe("Frieren: Beyond Journey's End");
    expect(localReference("Frieren", "anime", entries)).toBeNull();
  });

  it("prefers an exact title over a partial title within the same type", () => {
    const entries = [
      baseEntry({ id: "long", title: "Solo Leveling: Ragnarok", type: "manhwa", total: 100, seasons: undefined }),
      baseEntry({ id: "exact", title: "Solo Leveling", type: "manhwa", total: 200, seasons: undefined }),
    ];
    expect(localReference("Solo Leveling", "manhwa", entries)?.total).toBe(200);
  });

  it("does not expose a legacy local image as a remote cover", () => {
    const entries = [baseEntry({ id: "local-image", title: "Local Image", type: "anime", cover: { kind: "local", assetId: "asset-1" } })];
    expect(localReference("Local Image", "anime", entries)?.cover).toBeNull();
  });
});

describe("bundled catalog type isolation", () => {
  it("never returns the Solo Leveling anime record for a manhwa lookup", () => {
    const manhwa = localReference("Solo Leveling", "manhwa");
    expect(manhwa).not.toBeNull();
    expect(manhwa?.type).toBe("manhwa");
    expect(manhwa?.title).toBe("Solo Leveling");
    expect(manhwa?.format).toBe("Webtoon");
    expect(manhwa?.total).toBe(179);
    expect(manhwa?.year).toBe(2018);
    expect(manhwa?.seasons).toBeUndefined();
    expect(manhwa?.synopsis).toContain("Jinwoo");

    const anime = localReference("Solo Leveling", "anime");
    expect(anime?.type).toBe("anime");
    expect(anime?.format).toBe("TV series");
    expect(anime?.total).toBe(12);
    expect(anime?.year).toBe(2024);
    expect(anime?.seasons).toBeUndefined();
    expect(anime?.volumes).toBeUndefined();
    expect(anime?.synopsis).not.toContain("Jinwoo");

    expect(manhwa).not.toEqual(anime);
    expect(manhwa?.cover).not.toBe(anime?.cover);
  });

  it("returns no match for Solo Leveling in types that have no record", () => {
    expect(localReference("Solo Leveling", "manga")).toBeNull();
    expect(localReference("Solo Leveling", "manhua")).toBeNull();
  });
});

describe("lookup request validation", () => {
  const params = (title: string | null, type: string | null) => ({ get: (name: string) => name === "title" ? title : name === "type" ? type : null });

  it("requires a title and a valid media type", () => {
    expect(parseLookupRequest(params("", "anime"))).toMatchObject({ ok: false, status: 400 });
    expect(parseLookupRequest(params("   ", "anime"))).toMatchObject({ ok: false, status: 400 });
    expect(parseLookupRequest(params("A".repeat(121), "anime"))).toMatchObject({ ok: false, status: 400 });
    expect(parseLookupRequest(params("Solo Leveling", null))).toMatchObject({ ok: false, status: 400 });
    expect(parseLookupRequest(params("Solo Leveling", "novel"))).toMatchObject({ ok: false, status: 400 });
    expect(parseLookupRequest(params("Solo Leveling", "manhwa"))).toEqual({ ok: true, title: "Solo Leveling", type: "manhwa" });
    expect(parseLookupRequest(params("  Solo   Leveling ", "anime"))).toEqual({ ok: true, title: "Solo Leveling", type: "anime" });
  });
});

describe("AniList mapping", () => {
  beforeEach(() => {
    clearAniListCache();
  });

  const media = {
    title: { english: "Solo Leveling", romaji: "Ore dake Level Up na Ken" },
    format: "TV",
    countryOfOrigin: "KR",
    status: "FINISHED",
    episodes: 12,
    chapters: 200,
    volumes: 14,
    genres: ["Action", "Sci-Fi"],
    description: "<p>A hunter gets a system.</p>",
    startDate: { year: 2024 },
    coverImage: { extraLarge: "https://example.com/cover-xl.jpg", large: "https://example.com/cover.jpg" },
  };

  it("maps anime counts to episodes and seasons", () => {
    const ref = mapAniListMedia(media, "anime", "Solo Leveling");
    expect(ref.total).toBe(12);
    expect(ref.seasons).toBe(1);
    expect(ref.volumes).toBeUndefined();
    expect(ref.format).toBe("TV series");
    expect(ref.countryOfOrigin).toBe("KR");
    expect(ref.status).toBe("completed");
    expect(ref.genres).toEqual(["Action", "Science fiction"]);
    expect(ref.synopsis).toBe("A hunter gets a system.");
    expect(ref.title).toBe("Solo Leveling");
  });

  it("uses the sharpest cover and falls back to the large cover", () => {
    expect(mapAniListMedia(media, "anime", "Solo Leveling").cover).toBe("https://example.com/cover-xl.jpg");
    expect(mapAniListMedia({ ...media, coverImage: { large: "https://example.com/cover.jpg" } }, "anime", "Solo Leveling").cover).toBe("https://example.com/cover.jpg");
    expect(mapAniListMedia({ ...media, coverImage: null }, "anime", "Solo Leveling").cover).toBeUndefined();
  });

  it("maps manga counts to chapters and volumes without mixing them", () => {
    const ref = mapAniListMedia(media, "manhwa", "Solo Leveling");
    expect(ref.total).toBe(200);
    expect(ref.volumes).toBe(14);
    expect(ref.seasons).toBeUndefined();
  });

  it("does not turn missing counts into zero or guess chapters from volumes", () => {
    const ref = mapAniListMedia({ title: { romaji: "No Counts" }, volumes: 7 }, "manga", "Fallback");
    expect(ref.total).toBeUndefined();
    expect(ref.volumes).toBe(7);
    expect(ref.title).toBe("No Counts");
  });

  it("rejects malformed reference payloads", () => {
    expect(isValidReferencePayload({ title: "Ok", total: 12, genres: ["Action"] })).toBe(true);
    expect(isValidReferencePayload(null)).toBe(false);
    expect(isValidReferencePayload({ total: -1 })).toBe(false);
    expect(isValidReferencePayload({ title: 42 })).toBe(false);
    expect(isValidReferencePayload({ genres: ["Action", 3] })).toBe(false);
    expect(isValidReferencePayload({ cover: 12 })).toBe(false);
  });

  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  const retryOptions = { timeoutMs: 20, maxAttempts: 2, retryDelayMs: 0, sleep: async () => {} };

  it("maps a successful AniList response and sends the expected query", async () => {
    const good = vi.fn(async () => json({ data: { Media: media } }));
    const result = await fetchAniListReference("Solo Leveling", "anime", { fetchImpl: good as unknown as typeof fetch });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok result");
    expect(result.reference.total).toBe(12);
    expect(result.cached).toBe(false);
    const call = good.mock.calls[0] as unknown as [string, RequestInit];
    const body = JSON.parse(String(call[1].body));
    expect(body.variables).toEqual({ search: "Solo Leveling", type: "ANIME" });
    expect(body.query).toContain("countryOfOrigin");
    expect(body.query).toContain("coverImage { extraLarge large }");
    expect(call[1].cache).toBe("no-store");
  });

  it("returns clear errors for no match, rate limits, server failures, and offline requests", async () => {
    const empty = vi.fn(async () => json({ data: { Media: null } }));
    expect(await fetchAniListReference("Nothing", "manga", { fetchImpl: empty as unknown as typeof fetch, ...retryOptions })).toEqual({ status: "not_found" });
    expect(empty).toHaveBeenCalledTimes(1);

    const notFound = vi.fn(async () => new Response("not found", { status: 404 }));
    expect(await fetchAniListReference("Nothing", "manga", { fetchImpl: notFound as unknown as typeof fetch, ...retryOptions })).toEqual({ status: "not_found" });
    expect(notFound).toHaveBeenCalledTimes(1);

    const limited = vi.fn(async () => new Response("rate limited", { status: 429 }));
    const limitedResult = await fetchAniListReference("Nothing", "manhwa", { fetchImpl: limited as unknown as typeof fetch, ...retryOptions });
    expect(limitedResult.status).toBe("error");
    if (limitedResult.status === "error") {
      expect(limitedResult.reason).toBe("rate_limited");
      expect(limitedResult.message).toContain("too many requests");
    }
    expect(limited).toHaveBeenCalledTimes(1);

    const failed = vi.fn(async () => new Response("error", { status: 500 }));
    const failedResult = await fetchAniListReference("Nothing", "manhwa", { fetchImpl: failed as unknown as typeof fetch, ...retryOptions });
    expect(failedResult.status).toBe("error");
    if (failedResult.status === "error") {
      expect(failedResult.reason).toBe("unavailable");
      expect(failedResult.message).toContain("unavailable");
    }
    expect(failed).toHaveBeenCalledTimes(2);

    const offline = vi.fn(async () => { throw new Error("offline"); });
    const offlineResult = await fetchAniListReference("Nothing", "anime", { fetchImpl: offline as unknown as typeof fetch, ...retryOptions });
    expect(offlineResult.status).toBe("error");
    if (offlineResult.status === "error") expect(offlineResult.reason).toBe("unavailable");
    expect(offline).toHaveBeenCalledTimes(2);
  });

  it("times out a slow response, retries, and recovers when the next attempt succeeds", async () => {
    let aborted = false;
    const fetchMock = vi.fn()
      .mockImplementationOnce((_url: string, init: RequestInit) => {
        init.signal?.addEventListener("abort", () => { aborted = true; });
        return new Promise<Response>(() => {});
      })
      .mockResolvedValueOnce(json({ data: { Media: media } }));
    const started = Date.now();
    const result = await fetchAniListReference("Slow Recovery", "anime", { fetchImpl: fetchMock as unknown as typeof fetch, timeoutMs: 20, maxAttempts: 2, retryDelayMs: 0, sleep: async () => {} });
    expect(result.status).toBe("ok");
    if (result.status === "ok") expect(result.reference.total).toBe(12);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(aborted).toBe(true);
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it("returns a timeout error when every attempt is slow", async () => {
    const fetchMock = vi.fn(() => new Promise<Response>(() => {}));
    const result = await fetchAniListReference("Always Slow", "manga", { fetchImpl: fetchMock as unknown as typeof fetch, ...retryOptions });
    expect(result.status).toBe("error");
    if (result.status === "error") {
      expect(result.reason).toBe("timeout");
      expect(result.message).toContain("did not respond in time");
    }
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("retries a failed server response and returns the next good result", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response("error", { status: 503 }))
      .mockResolvedValueOnce(json({ data: { Media: media } }));
    const result = await fetchAniListReference("Retry Works", "manhwa", { fetchImpl: fetchMock as unknown as typeof fetch, retryDelayMs: 0 });
    expect(result.status).toBe("ok");
    if (result.status === "ok") expect(result.reference.total).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("returns a clear error for a malformed response", async () => {
    const fetchMock = vi.fn(async () => new Response("not json", { status: 200 }));
    const result = await fetchAniListReference("Broken JSON", "anime", { fetchImpl: fetchMock as unknown as typeof fetch, ...retryOptions });
    expect(result.status).toBe("error");
    if (result.status === "error") expect(result.reason).toBe("unavailable");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("caches successful lookups briefly and keeps media types separate", async () => {
    const fetchMock = vi.fn(async () => json({ data: { Media: media } }));
    const options = { fetchImpl: fetchMock as unknown as typeof fetch };
    const first = await fetchAniListReference("Solo Leveling", "anime", options);
    const second = await fetchAniListReference("  solo   LEVELING ", "anime", options);
    expect(first).toMatchObject({ status: "ok", cached: false });
    expect(second).toMatchObject({ status: "ok", cached: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const otherType = await fetchAniListReference("Solo Leveling", "manhwa", options);
    expect(otherType).toMatchObject({ status: "ok", cached: false });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not cache failed lookups", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response("error", { status: 500 }))
      .mockResolvedValueOnce(json({ data: { Media: media } }));
    const options = { fetchImpl: fetchMock as unknown as typeof fetch, maxAttempts: 1, retryDelayMs: 0, timeoutMs: 20, sleep: async () => {} };
    const first = await fetchAniListReference("Not Cached", "anime", options);
    expect(first.status).toBe("error");
    const second = await fetchAniListReference("Not Cached", "anime", options);
    expect(second).toMatchObject({ status: "ok", cached: false });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

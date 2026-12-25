import { describe, expect, it, vi } from "vitest";
import type { Entry } from "@/types/library";
import { fetchAniListReference, isValidReferencePayload, localReference, mapAniListMedia, parseLookupRequest } from "@/lib/metadata";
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
    coverImage: { large: "https://example.com/cover.jpg" },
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

  it("returns null when AniList is unavailable or has no match", async () => {
    const good = vi.fn(async () => new Response(JSON.stringify({ data: { Media: media } }), { status: 200 }));
    const ref = await fetchAniListReference("Solo Leveling", "anime", good as unknown as typeof fetch);
    expect(ref?.total).toBe(12);
    const call = good.mock.calls[0] as unknown as [string, RequestInit];
    const body = JSON.parse(String(call[1].body));
    expect(body.variables).toEqual({ search: "Solo Leveling", type: "ANIME" });
    expect(body.query).toContain("countryOfOrigin");

    const empty = vi.fn(async () => new Response(JSON.stringify({ data: { Media: null } }), { status: 200 }));
    expect(await fetchAniListReference("Nothing", "manga", empty as unknown as typeof fetch)).toBeNull();
    const failed = vi.fn(async () => new Response("error", { status: 500 }));
    expect(await fetchAniListReference("Nothing", "manga", failed as unknown as typeof fetch)).toBeNull();
    const offline = vi.fn(async () => { throw new Error("offline"); });
    expect(await fetchAniListReference("Nothing", "manhwa", offline as unknown as typeof fetch)).toBeNull();
  });
});

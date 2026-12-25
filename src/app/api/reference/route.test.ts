import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/reference/route";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("reference route", () => {
  it("rejects invalid lookup input before asking AniList", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const missingTitle = await GET(new NextRequest("http://localhost/api/reference?title=&type=anime"));
    expect(missingTitle.status).toBe(400);
    expect(await missingTitle.json()).toEqual({ ok: false, error: "Enter a title to look up." });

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
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    const response = await GET(new NextRequest("http://localhost/api/reference?title=Solo%20Leveling&type=manhwa"));
    expect(response.status).toBe(200);
    const payload = await response.json();
    expect(payload.ok).toBe(true);
    expect(payload.source).toBe("local");
    expect(payload.reference.type).toBe("manhwa");
    expect(payload.reference.format).toBe("Webtoon");
    expect(payload.reference.total).toBe(179);
    expect(payload.reference.year).toBe(2018);
    expect(payload.reference.seasons).toBeUndefined();
  });

  it("returns 404 for Solo Leveling in a type with no matching record", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    const response = await GET(new NextRequest("http://localhost/api/reference?title=Solo%20Leveling&type=manga"));
    expect(response.status).toBe(404);
    expect((await response.json()).ok).toBe(false);
  });
});

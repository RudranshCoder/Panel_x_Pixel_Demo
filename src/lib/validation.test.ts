import { describe, expect, it } from "vitest";
import type { Entry } from "@/types/library";
import { isHttpUrl, legacyImageRefs, normalizeActivity, normalizeEntry, validateEntryInput } from "@/lib/validation";
import { baseEntry } from "@/lib/test-helpers";

describe("entry validation", () => {
  it("accepts a valid entry and trims text", () => {
    const result = validateEntryInput(baseEntry({ title: "  Spaced Title  ", genres: [" Action ", "Action", "Drama"] }));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.title).toBe("Spaced Title");
      expect(result.value.genres).toEqual(["Action", "Drama"]);
    }
  });

  it("rejects empty titles and invalid numbers", () => {
    expect(validateEntryInput(baseEntry({ title: "   " })).ok).toBe(false);
    expect(validateEntryInput(baseEntry({ total: 0 })).ok).toBe(false);
    expect(validateEntryInput(baseEntry({ total: 10, progress: 11 })).ok).toBe(false);
    expect(validateEntryInput(baseEntry({ progress: 1.5 })).ok).toBe(false);
    expect(validateEntryInput(baseEntry({ score: 11 })).ok).toBe(false);
    expect(validateEntryInput(baseEntry({ year: 1800 })).ok).toBe(false);
    expect(validateEntryInput(baseEntry({ art: "unknown" as Entry["art"] })).ok).toBe(false);
  });

  it("enforces status and progress rules", () => {
    expect(validateEntryInput(baseEntry({ status: "planned", progress: 2 })).ok).toBe(false);
    expect(validateEntryInput(baseEntry({ status: "completed", progress: 2 })).ok).toBe(false);
    expect(validateEntryInput(baseEntry({ status: "in_progress", progress: 12 })).ok).toBe(false);
    expect(validateEntryInput(baseEntry({ status: "on_hold", progress: 5 })).ok).toBe(true);
    expect(validateEntryInput(baseEntry({ status: "dropped", progress: 0 })).ok).toBe(true);
    expect(validateEntryInput(baseEntry({ status: "completed", progress: 12 })).ok).toBe(true);
  });

  it("separates seasons for anime and volumes for manga family", () => {
    expect(validateEntryInput(baseEntry({ type: "anime", seasons: 2 })).ok).toBe(true);
    expect(validateEntryInput(baseEntry({ type: "anime", volumes: 2 })).ok).toBe(false);
    expect(validateEntryInput(baseEntry({ type: "manhwa", status: "in_progress", progress: 2, total: 50, seasons: undefined, volumes: 5 })).ok).toBe(true);
    expect(validateEntryInput(baseEntry({ type: "manhwa", status: "in_progress", progress: 2, total: 50, seasons: 5 })).ok).toBe(false);
  });

  it("validates image references and blocks unsafe links", () => {
    expect(validateEntryInput(baseEntry({ cover: { kind: "remote", url: "https://example.com/a.jpg" } })).ok).toBe(true);
    expect(validateEntryInput(baseEntry({ cover: { kind: "local", assetId: "abc-123" } })).ok).toBe(true);
    expect(validateEntryInput(baseEntry({ cover: { kind: "remote", url: "javascript:alert(1)" } })).ok).toBe(false);
    expect(validateEntryInput(baseEntry({ cover: { kind: "remote", url: "data:image/png;base64,ZmFrZQ==" } })).ok).toBe(false);
    expect(validateEntryInput(baseEntry({ panel: { kind: "remote", url: "ftp://example.com/a.jpg" } })).ok).toBe(false);
    expect(isHttpUrl("https://example.com/a.jpg")).toBe(true);
    expect(isHttpUrl("http://example.com")).toBe(true);
    expect(isHttpUrl("not a url")).toBe(false);
    expect(isHttpUrl("data:text/html,hi")).toBe(false);
  });
});

describe("stored data normalization", () => {
  it("migrates legacy seasons to volumes for manga, manhwa and manhua", () => {
    const legacy = { id: "old", title: "Old Manhwa", type: "manhwa", status: "in_progress", progress: 3, total: 20, seasons: 4, year: 2020, favorite: false, genres: ["Action"], synopsis: "", art: "city" };
    const entry = normalizeEntry(legacy)!;
    expect(entry.volumes).toBe(4);
    expect(entry.seasons).toBeUndefined();
    expect(entry.type).toBe("manhwa");
  });

  it("keeps seasons for anime", () => {
    const entry = normalizeEntry({ ...baseEntry(), seasons: 3 })!;
    expect(entry.seasons).toBe(3);
    expect(entry.volumes).toBeUndefined();
  });

  it("fixes status invariants on load", () => {
    expect(normalizeEntry(baseEntry({ status: "completed", progress: 2 }))?.progress).toBe(12);
    expect(normalizeEntry(baseEntry({ status: "planned", progress: 2 }))?.progress).toBe(0);
    const full = normalizeEntry(baseEntry({ status: "in_progress", progress: 12 }))!;
    expect(full.status).toBe("completed");
    expect(full.progress).toBe(12);
  });

  it("keeps legacy base64 covers for later migration", () => {
    const dataUrl = "data:image/png;base64,ZmFrZS1wbmc=";
    const entry = normalizeEntry({ ...baseEntry(), cover: dataUrl })!;
    expect(entry.cover).toEqual({ kind: "remote", url: dataUrl });
    expect(legacyImageRefs([entry])).toHaveLength(1);
  });

  it("omits missing cover so the catalog cover can fill it", () => {
    const entry = normalizeEntry({ id: "x", title: "X", type: "anime", status: "planned", progress: 0, total: 1 })!;
    expect(entry.cover).toBeUndefined();
    expect(entry.format).toBe("TV series");
  });

  it("rejects damaged records and drops invalid activity items", () => {
    expect(normalizeEntry({ id: "", title: "No ID", type: "anime" })).toBeNull();
    expect(normalizeEntry({ id: "x", title: "Bad type", type: "book" })).toBeNull();
    expect(normalizeEntry("nope")).toBeNull();
    const activity = normalizeActivity([
      { id: "a", entryId: "x", title: "X", type: "anime", kind: "progress", detail: "ok", at: "2026-01-01T00:00:00.000Z", undo: { progress: 2, status: "in_progress" } },
      { id: "b", entryId: "x", title: "X", type: "anime", kind: "wrong", detail: "", at: "2026-01-01T00:00:00.000Z" },
      null,
    ]);
    expect(activity).toHaveLength(1);
    expect(activity[0].undo).toEqual({ progress: 2, status: "in_progress" });
  });
});

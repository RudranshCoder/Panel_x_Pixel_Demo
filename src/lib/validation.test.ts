import { describe, expect, it } from "vitest";
import type { Entry } from "@/types/library";
import { isHttpUrl, validateEntryInput } from "@/lib/validation";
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


import type { Entry } from "@/types/library";

export function baseEntry(overrides: Partial<Entry> = {}): Entry {
  return {
    id: "test-title",
    title: "Test Title",
    type: "anime",
    status: "in_progress",
    progress: 2,
    total: 12,
    seasons: 1,
    cover: null,
    panel: null,
    score: null,
    favorite: false,
    year: 2024,
    format: "TV series",
    genres: ["Action"],
    synopsis: "A test synopsis.",
    art: "forest",
    ...overrides,
  };
}

export class MemoryStorage {
  private data = new Map<string, string>();
  failWrites = false;
  failWritesWith: "quota" | "other" = "quota";

  getItem(key: string): string | null {
    return this.data.has(key) ? this.data.get(key)! : null;
  }

  setItem(key: string, value: string): void {
    if (this.failWrites) {
      if (this.failWritesWith === "quota") {
        const error = new Error("quota");
        error.name = "QuotaExceededError";
        throw error;
      }
      throw new Error("Storage blocked");
    }
    this.data.set(key, value);
  }

  removeItem(key: string): void {
    this.data.delete(key);
  }

  keys(): string[] {
    return Array.from(this.data.keys());
  }
}

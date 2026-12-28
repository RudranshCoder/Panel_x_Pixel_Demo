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

  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }

  keys(): string[] {
    return Array.from(this.data.keys());
  }
}

import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Entry } from "@/types/library";
import {
  changeEntry, getBackupReminder, getStoreState, initStore, markBackup, resetDemo, resetStoreForTests, restoreBackup, syncFromOtherTab, updateDemo,
} from "@/lib/demo-store";
import { ARCHIVE_KEY, LEGACY_ARCHIVE_KEY } from "@/lib/storage";
import { getImage, putImageBlob, resetImageStoreForTests } from "@/lib/image-store";
import { BACKUP_FORMAT, BACKUP_VERSION, type BackupFile } from "@/lib/backup";
import { MemoryStorage, baseEntry } from "@/lib/test-helpers";

let storage: MemoryStorage;

beforeEach(() => {
  resetStoreForTests();
  resetImageStoreForTests();
  Object.assign(globalThis, { indexedDB: new IDBFactory() });
  storage = new MemoryStorage();
  Object.assign(globalThis, { window: { localStorage: storage } });
});

afterEach(() => {
  resetStoreForTests();
  vi.unstubAllGlobals();
});

async function waitFor(check: () => Promise<boolean> | boolean, timeout = 1000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await check()) return;
    await new Promise(resolve => setTimeout(resolve, 15));
  }
}

function addedEntry(overrides: Partial<Entry> = {}): Entry {
  return baseEntry({ id: "new-one", title: "New One", status: "in_progress", progress: 2, total: 10, seasons: 1, ...overrides });
}

describe("store hydration and persistence", () => {
  it("loads an empty archive without writing demo data first", async () => {
    await initStore();
    const state = getStoreState();
    expect(state.hydrated).toBe(true);
    expect(state.storage.status).toBe("saved");
    expect(state.entries.length).toBeGreaterThan(0);
    expect(storage.getItem(ARCHIVE_KEY)).toBeNull();
  });

  it("adds and updates entries in version 3 storage", async () => {
    await initStore();
    const add = updateDemo(state => ({ ...state, entries: [addedEntry(), ...state.entries] }));
    expect(add.ok).toBe(true);
    const raw = JSON.parse(storage.getItem(ARCHIVE_KEY)!);
    expect(raw.version).toBe(3);
    expect(raw.entries[0].id).toBe("new-one");

    const change = changeEntry("new-one", { progress: 5 });
    expect(change.ok).toBe(true);
    if (change.ok) expect(change.save.ok).toBe(true);
    expect(JSON.parse(storage.getItem(ARCHIVE_KEY)!).entries[0].progress).toBe(5);
    expect(getStoreState().activity[0].kind).toBe("progress");
  });

  it("migrates a legacy v2 archive and its base64 cover", async () => {
    const legacy = {
      entries: [{
        id: "old-one", title: "Old One", type: "manhwa", status: "in_progress", progress: 2, total: 10,
        seasons: 3, cover: "data:image/png;base64,ZmFrZS1wbmc=", score: null, favorite: false,
        year: 2020, genres: ["Action"], synopsis: "", art: "city",
      }],
      activity: [],
      compact: true,
      reduceMotion: false,
      manhwaSeeded: true,
      manhuaSeeded: true,
      manhuaV2Seeded: true,
    };
    storage.setItem(LEGACY_ARCHIVE_KEY, JSON.stringify(legacy));
    await initStore();
    const state = getStoreState();
    expect(state.storage.status).toBe("saved");
    expect(state.compact).toBe(true);
    expect(state.entries).toHaveLength(1);
    expect(state.entries[0].volumes).toBe(3);
    expect(state.entries[0].seasons).toBeUndefined();
    expect(state.entries[0].cover?.kind).toBe("local");
    if (state.entries[0].cover?.kind === "local") {
      expect(await getImage(state.entries[0].cover.assetId)).not.toBeNull();
    }
    const raw = JSON.parse(storage.getItem(ARCHIVE_KEY)!);
    expect(raw.version).toBe(3);
    expect(raw.entries[0].cover.kind).toBe("local");
    // The old saved copy stays intact.
    expect(storage.getItem(LEGACY_ARCHIVE_KEY)).not.toBeNull();
  });

  it("keeps damaged stored data intact, hides sample data, and blocks overwrites", async () => {
    storage.setItem(ARCHIVE_KEY, "{broken json");
    await initStore();
    const state = getStoreState();
    expect(state.storage.status).toBe("corrupt");
    expect(state.hydrated).toBe(true);
    expect(state.entries).toEqual([]);
    expect(state.activity).toEqual([]);
    const update = updateDemo(current => ({ ...current, compact: true }));
    expect(update.ok).toBe(false);
    expect(update.status).toBe("corrupt");
    expect(storage.getItem(ARCHIVE_KEY)).toBe("{broken json");
    // Reset is an explicit action, so it can replace the damaged copy.
    const reset = resetDemo();
    expect(reset.ok).toBe(true);
    expect(getStoreState().storage.status).toBe("saved");
    expect(JSON.parse(storage.getItem(ARCHIVE_KEY)!).version).toBe(3);
  });

  it("uses memory only when browser storage is unavailable", async () => {
    Object.assign(globalThis, { window: undefined });
    await initStore();
    const state = getStoreState();
    expect(state.storage.status).toBe("memory-only");
    expect(state.storage.message).toContain("unavailable");
    const update = updateDemo(current => ({ ...current, compact: true }));
    expect(update.ok).toBe(false);
    expect(update.status).toBe("memory-only");
    expect(getStoreState().compact).toBe(true);
  });

  it("reports a failed save and keeps changes usable in memory", async () => {
    await initStore();
    updateDemo(state => ({ ...state, entries: [addedEntry(), ...state.entries] }));
    const before = storage.getItem(ARCHIVE_KEY);
    storage.failWrites = true;
    const failed = changeEntry("new-one", { progress: 6 });
    expect(failed.ok).toBe(true);
    if (failed.ok) {
      expect(failed.save.ok).toBe(false);
      expect(failed.save.status).toBe("save-failed");
      expect(failed.save.error).toContain("full");
    }
    expect(getStoreState().storage.status).toBe("save-failed");
    expect(getStoreState().entries.find(entry => entry.id === "new-one")?.progress).toBe(6);
    expect(storage.getItem(ARCHIVE_KEY)).toBe(before);

    storage.failWrites = false;
    const retry = changeEntry("new-one", { progress: 7 });
    expect(retry.ok && retry.save.ok).toBe(true);
    expect(getStoreState().storage.status).toBe("saved");
  });
});

describe("status, journal, and cleanup flows", () => {
  beforeEach(async () => {
    await initStore();
    updateDemo(state => ({ ...state, entries: [addedEntry(), ...state.entries] }));
  });

  it("logs one completion entry and does not duplicate it", () => {
    const first = changeEntry("new-one", { status: "completed", progress: 2 });
    expect(first.ok).toBe(false);
    if (!first.ok) expect(first.error).toContain("10");

    const confirmed = changeEntry("new-one", { status: "completed", progress: 2 }, { confirmed: true });
    expect(confirmed.ok).toBe(true);
    const entry = getStoreState().entries.find(item => item.id === "new-one")!;
    expect(entry.status).toBe("completed");
    expect(entry.progress).toBe(10);
    const completions = getStoreState().activity.filter(item => item.entryId === "new-one" && item.kind === "completed");
    expect(completions).toHaveLength(1);

    const again = changeEntry("new-one", { status: "completed", progress: 10 });
    expect(again.ok).toBe(true);
    expect(getStoreState().activity.filter(item => item.entryId === "new-one" && item.kind === "completed")).toHaveLength(1);
  });

  it("keeps progress inside the total and blocks contradictions", () => {
    const tooHigh = changeEntry("new-one", { progress: 99 });
    expect(tooHigh.ok).toBe(false);
    expect(getStoreState().entries.find(entry => entry.id === "new-one")?.progress).toBe(2);
    const fullProgress = changeEntry("new-one", { progress: 10, status: "in_progress" });
    expect(fullProgress.ok).toBe(false);
  });

  it("requires confirmation before resetting progress to Planned", () => {
    const unconfirmed = changeEntry("new-one", { status: "planned", progress: 0 });
    expect(unconfirmed.ok).toBe(false);
    if (!unconfirmed.ok) expect(unconfirmed.error).toContain("reset progress");
    const planned = getStoreState().entries.find(entry => entry.id === "new-one");
    expect(planned?.status).toBe("in_progress");
    expect(planned?.progress).toBe(2);

    const confirmed = changeEntry("new-one", { status: "planned", progress: 0 }, { confirmed: true });
    expect(confirmed.ok).toBe(true);
    const entry = getStoreState().entries.find(item => item.id === "new-one")!;
    expect(entry.status).toBe("planned");
    expect(entry.progress).toBe(0);
  });

  it("keeps partial progress on hold and dropped", () => {
    expect(changeEntry("new-one", { status: "on_hold" }).ok).toBe(true);
    expect(getStoreState().entries.find(entry => entry.id === "new-one")?.progress).toBe(2);
    expect(getStoreState().activity[0].detail).toBe("Status changed to On hold");
    expect(changeEntry("new-one", { status: "dropped" }).ok).toBe(true);
    expect(getStoreState().entries.find(entry => entry.id === "new-one")?.progress).toBe(2);
    expect(getStoreState().activity[0].detail).toBe("Status changed to Dropped");
  });

  it("removes local images only when no remaining entry uses them", async () => {
    const stored = await putImageBlob(new Blob(["img"], { type: "image/png" }), "shared.png");
    const shared = { kind: "local" as const, assetId: stored.id };
    updateDemo(state => ({
      ...state,
      entries: [
        { ...addedEntry({ id: "img-a", title: "Image A" }), cover: shared },
        { ...addedEntry({ id: "img-b", title: "Image B" }), cover: shared },
        ...state.entries,
      ],
    }));
    expect(await getImage(stored.id)).not.toBeNull();

    updateDemo(state => ({ ...state, entries: state.entries.filter(entry => entry.id !== "img-a") }));
    await waitFor(async () => (await getImage(stored.id)) !== null);
    expect(await getImage(stored.id)).not.toBeNull();

    updateDemo(state => ({ ...state, entries: state.entries.filter(entry => entry.id !== "img-b") }));
    await waitFor(async () => (await getImage(stored.id)) === null);
    expect(await getImage(stored.id)).toBeNull();
  });
});

describe("backup import through the store", () => {
  it("keeps the current archive when the imported archive cannot be saved", async () => {
    await initStore();
    const before = getStoreState().entries.map(entry => entry.id);
    const backup: BackupFile = {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      exportedAt: "2026-12-20T10:00:00.000Z",
      archive: {
        entries: [addedEntry({ id: "imported-one", title: "Imported One" })],
        activity: [],
        preferences: { compact: true, reduceMotion: true },
      },
      assets: [],
    };
    storage.failWrites = true;
    const result = await restoreBackup(backup);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("full");
    expect(getStoreState().entries.map(entry => entry.id)).toEqual(before);
    expect(getStoreState().compact).toBe(false);

    storage.failWrites = false;
    const good = await restoreBackup(backup);
    expect(good.ok).toBe(true);
    if (good.ok) expect(good.imageCount).toBe(0);
    expect(getStoreState().entries.map(entry => entry.id)).toEqual(["imported-one"]);
    expect(getStoreState().compact).toBe(true);
    expect(getStoreState().lastBackupAt).toBeNull();
  });

  it("does not let a corrupt archive block an explicit valid import", async () => {
    storage.setItem(ARCHIVE_KEY, "not json");
    await initStore();
    expect(getStoreState().storage.status).toBe("corrupt");
    expect(getStoreState().entries).toEqual([]);
    const backup: BackupFile = {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      exportedAt: "2026-12-20T10:00:00.000Z",
      archive: { entries: [], activity: [], preferences: { compact: false, reduceMotion: false } },
      assets: [],
    };
    const result = await restoreBackup(backup);
    expect(result.ok).toBe(true);
    expect(getStoreState().storage.status).toBe("saved");
  });
});

describe("archive protection", () => {
  it("asks the browser for persistent storage and records the status", async () => {
    vi.stubGlobal("navigator", { storage: { persist: async () => true } });
    await initStore();
    expect(getStoreState().persistentStorage).toBe("granted");

    resetStoreForTests();
    vi.stubGlobal("navigator", { storage: { persist: async () => false } });
    await initStore();
    expect(getStoreState().persistentStorage).toBe("denied");
  });

  it("reminds about backups until an export covers new changes", async () => {
    await initStore();
    expect(getBackupReminder(getStoreState())).toBe("no-backup");
    expect(markBackup().ok).toBe(true);
    expect(getBackupReminder(getStoreState())).toBe("none");
    updateDemo(state => ({ ...state, compact: !state.compact }));
    expect(getBackupReminder(getStoreState())).toBe("none");
    updateDemo(state => ({ ...state, entries: [addedEntry(), ...state.entries] }));
    expect(getBackupReminder(getStoreState())).toBe("changed");
    expect(JSON.parse(storage.getItem(ARCHIVE_KEY)!).changedSinceBackup).toBe(true);
    expect(markBackup().ok).toBe(true);
    expect(getBackupReminder(getStoreState())).toBe("none");
    changeEntry("new-one", { progress: 4 });
    expect(getBackupReminder(getStoreState())).toBe("changed");
  });

  it("keeps the change flag after a reload", async () => {
    await initStore();
    markBackup();
    changeEntry("frieren", { progress: 13 });
    resetStoreForTests();
    await initStore();
    expect(getStoreState().lastBackupAt).not.toBeNull();
    expect(getBackupReminder(getStoreState())).toBe("changed");
  });

  it("applies changes from another tab and keeps them on the next save", async () => {
    await initStore();
    updateDemo(state => ({ ...state, entries: [addedEntry({ id: "tab-a", title: "Tab A" }), ...state.entries] }));
    const other = JSON.parse(storage.getItem(ARCHIVE_KEY)!);
    other.entries = [baseEntry({ id: "tab-b", title: "Tab B" }), ...other.entries].map((entry: Entry) => entry.id === "tab-a" ? { ...entry, progress: 7 } : entry);
    const fromOther = JSON.stringify(other);
    storage.setItem(ARCHIVE_KEY, fromOther);

    expect(syncFromOtherTab(ARCHIVE_KEY, fromOther)).toBe(true);
    expect(getStoreState().entries.find(entry => entry.id === "tab-b")?.title).toBe("Tab B");
    expect(getStoreState().entries.find(entry => entry.id === "tab-a")?.progress).toBe(7);
    expect(syncFromOtherTab(ARCHIVE_KEY, fromOther)).toBe(false);
    expect(syncFromOtherTab("other-key", fromOther)).toBe(false);

    const changed = changeEntry("tab-b", { progress: 4 });
    expect(changed.ok).toBe(true);
    const saved = JSON.parse(storage.getItem(ARCHIVE_KEY)!);
    expect(saved.entries.some((entry: Entry) => entry.id === "tab-a" && entry.progress === 7)).toBe(true);
    expect(saved.entries.some((entry: Entry) => entry.id === "tab-b" && entry.progress === 4)).toBe(true);
  });

  it("picks up a newer saved copy before a save even without a storage event", async () => {
    await initStore();
    updateDemo(state => ({ ...state, entries: [addedEntry({ id: "tab-a", title: "Tab A" }), ...state.entries] }));
    const other = JSON.parse(storage.getItem(ARCHIVE_KEY)!);
    other.entries = [baseEntry({ id: "tab-b", title: "Tab B" }), ...other.entries];
    storage.setItem(ARCHIVE_KEY, JSON.stringify(other));

    const result = changeEntry("frieren", { progress: 13 });
    expect(result.ok).toBe(true);
    const saved = JSON.parse(storage.getItem(ARCHIVE_KEY)!);
    expect(saved.entries.some((entry: Entry) => entry.id === "tab-b")).toBe(true);
    expect(saved.entries.find((entry: Entry) => entry.id === "frieren").progress).toBe(13);
  });

  it("listens for storage events from the window", async () => {
    const handlers: Array<(event: { key: string | null; newValue: string | null }) => void> = [];
    Object.assign(globalThis, {
      window: {
        localStorage: storage,
        addEventListener: (type: string, handler: (event: { key: string | null; newValue: string | null }) => void) => {
          if (type === "storage") handlers.push(handler);
        },
      },
    });
    await initStore();
    expect(handlers).toHaveLength(1);
    updateDemo(state => ({ ...state, entries: [addedEntry({ id: "tab-a", title: "Tab A" }), ...state.entries] }));
    const other = JSON.parse(storage.getItem(ARCHIVE_KEY)!);
    other.entries = [baseEntry({ id: "tab-b", title: "Tab B" }), ...other.entries];
    const fromOther = JSON.stringify(other);
    storage.setItem(ARCHIVE_KEY, fromOther);
    handlers[0]({ key: ARCHIVE_KEY, newValue: fromOther });
    expect(getStoreState().entries.some(entry => entry.id === "tab-b")).toBe(true);
  });
});

describe("journal retention and updated times", () => {
  it("keeps every journal event instead of dropping old ones", async () => {
    await initStore();
    updateDemo(state => ({ ...state, entries: [addedEntry({ id: "long-run", title: "Long Run", total: 100, progress: 0 }), ...state.entries] }));
    for (let step = 1; step <= 40; step += 1) expect(changeEntry("long-run", { progress: step }).ok).toBe(true);
    expect(getStoreState().activity.filter(item => item.entryId === "long-run")).toHaveLength(40);
    const saved = JSON.parse(storage.getItem(ARCHIVE_KEY)!);
    expect(saved.activity.filter((item: { entryId: string }) => item.entryId === "long-run")).toHaveLength(40);
    resetStoreForTests();
    await initStore();
    expect(getStoreState().activity).toHaveLength(saved.activity.length);
  });

  it("stamps updatedAt on edits, favorites, and undo, and keeps it in storage", async () => {
    await initStore();
    expect(changeEntry("frieren", { progress: 13 }).ok).toBe(true);
    const first = getStoreState().entries.find(entry => entry.id === "frieren")?.updatedAt;
    expect(typeof first).toBe("string");
    await new Promise(resolve => setTimeout(resolve, 5));
    expect(changeEntry("frieren", { favorite: true }).ok).toBe(true);
    const second = getStoreState().entries.find(entry => entry.id === "frieren")?.updatedAt;
    expect(typeof second).toBe("string");
    expect(second).not.toBe(first);
    const saved = JSON.parse(storage.getItem(ARCHIVE_KEY)!);
    expect(saved.entries.find((entry: { id: string }) => entry.id === "frieren").updatedAt).toBe(second);
  });
});

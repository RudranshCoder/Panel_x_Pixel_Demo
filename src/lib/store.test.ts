import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Entry } from "@/types/library";
import {
  changeEntry, getBackupReminder, getStoreState, initStore, markBackup, resetDemo, resetStoreForTests, restoreBackup, THEME_KEY, updateDemo,
} from "@/lib/demo-store";
import { getImage, putImageBlob, resetImageStoreForTests } from "@/lib/image-store";
import { BACKUP_FORMAT, BACKUP_VERSION, type BackupFile } from "@/lib/backup";
import { demoEntries } from "@/data/demo";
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

describe("demo session store", () => {
  it("starts with sample titles and keeps titles out of browser storage", async () => {
    await initStore();
    const state = getStoreState();
    expect(state.hydrated).toBe(true);
    expect(state.lastSavedAt).toBeNull();
    expect(state.entries.length).toBe(demoEntries.length);

    const add = updateDemo(current => ({ ...current, entries: [addedEntry(), ...current.entries] }));
    expect(add.ok).toBe(true);
    expect(getStoreState().lastSavedAt).not.toBeNull();
    expect(changeEntry("new-one", { progress: 5 }).ok).toBe(true);
    expect(storage.keys()).toEqual([]);
  });

  it("saves changes for the visit and drops them on reload", async () => {
    await initStore();
    updateDemo(current => ({ ...current, entries: [addedEntry(), ...current.entries] }));
    const change = changeEntry("new-one", { progress: 5 });
    expect(change.ok).toBe(true);
    expect(getStoreState().entries.find(entry => entry.id === "new-one")?.progress).toBe(5);
    expect(getStoreState().activity[0].kind).toBe("progress");

    resetStoreForTests();
    await initStore();
    expect(getStoreState().entries.some(entry => entry.id === "new-one")).toBe(false);
    expect(getStoreState().entries.length).toBe(demoEntries.length);
  });

  it("refuses changes before the demo finishes loading", () => {
    const result = updateDemo(current => ({ ...current, compact: true }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("still loading");
  });

  it("keeps the theme after reload while titles and preferences reset", async () => {
    await initStore();
    expect(getStoreState().theme).toBe("dark");
    updateDemo(current => ({ ...current, theme: "light", compact: true, reduceMotion: true }));
    updateDemo(current => ({ ...current, entries: [addedEntry(), ...current.entries] }));
    expect(storage.getItem(THEME_KEY)).toBe("light");
    expect(storage.keys()).toEqual([THEME_KEY]);

    resetStoreForTests();
    await initStore();
    const state = getStoreState();
    expect(state.theme).toBe("light");
    expect(state.compact).toBe(false);
    expect(state.reduceMotion).toBe(false);
    expect(state.entries.some(entry => entry.id === "new-one")).toBe(false);
    expect(state.entries.length).toBe(demoEntries.length);
  });

  it("ignores an invalid stored theme", async () => {
    storage.setItem(THEME_KEY, "sepia");
    await initStore();
    expect(getStoreState().theme).toBe("dark");
  });

  it("reset restores the sample titles, preferences, and theme and saves the dark theme", async () => {
    await initStore();
    updateDemo(current => ({ ...current, theme: "system", compact: true, reduceMotion: true }));
    updateDemo(current => ({ ...current, entries: [addedEntry(), ...current.entries] }));
    expect(storage.getItem(THEME_KEY)).toBe("system");

    expect(resetDemo().ok).toBe(true);
    const state = getStoreState();
    expect(state.theme).toBe("dark");
    expect(state.compact).toBe(false);
    expect(state.reduceMotion).toBe(false);
    expect(state.entries.length).toBe(demoEntries.length);
    expect(storage.getItem(THEME_KEY)).toBe("dark");

    resetStoreForTests();
    await initStore();
    expect(getStoreState().theme).toBe("dark");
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
  it("imports a backup into the current demo visit", async () => {
    await initStore();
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
    const result = await restoreBackup(backup);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.imageCount).toBe(0);
    expect(getStoreState().entries.map(entry => entry.id)).toEqual(["imported-one"]);
    expect(getStoreState().compact).toBe(true);
    expect(getStoreState().reduceMotion).toBe(true);
    expect(getStoreState().lastBackupAt).toBeNull();

    resetStoreForTests();
    await initStore();
    expect(getStoreState().entries.length).toBe(demoEntries.length);
  });

  it("keeps the current titles when an imported file is not a valid backup", async () => {
    await initStore();
    const before = getStoreState().entries.map(entry => entry.id);
    const result = await restoreBackup({ format: "wrong" } as unknown as BackupFile);
    expect(result.ok).toBe(false);
    expect(getStoreState().entries.map(entry => entry.id)).toEqual(before);
  });
});

describe("demo data helpers", () => {
  it("reminds about backups until an export covers new changes", async () => {
    await initStore();
    expect(getBackupReminder(getStoreState())).toBe("no-backup");
    expect(markBackup().ok).toBe(true);
    expect(getBackupReminder(getStoreState())).toBe("none");
    updateDemo(state => ({ ...state, compact: !state.compact }));
    expect(getBackupReminder(getStoreState())).toBe("none");
    updateDemo(state => ({ ...state, entries: [addedEntry(), ...state.entries] }));
    expect(getBackupReminder(getStoreState())).toBe("changed");
    expect(markBackup().ok).toBe(true);
    expect(getBackupReminder(getStoreState())).toBe("none");
    changeEntry("new-one", { progress: 4 });
    expect(getBackupReminder(getStoreState())).toBe("changed");
  });

  it("keeps every journal event for the session", async () => {
    await initStore();
    updateDemo(state => ({ ...state, entries: [addedEntry({ id: "long-run", title: "Long Run", total: 100, progress: 0 }), ...state.entries] }));
    for (let step = 1; step <= 40; step += 1) expect(changeEntry("long-run", { progress: step }).ok).toBe(true);
    expect(getStoreState().activity.filter(item => item.entryId === "long-run")).toHaveLength(40);
    const seedCount = getStoreState().activity.length - 40;

    resetStoreForTests();
    await initStore();
    expect(getStoreState().activity.filter(item => item.entryId === "long-run")).toHaveLength(0);
    expect(getStoreState().activity).toHaveLength(seedCount);
  });

  it("stamps updatedAt on edits and favorites", async () => {
    await initStore();
    expect(changeEntry("frieren", { progress: 13 }).ok).toBe(true);
    const first = getStoreState().entries.find(entry => entry.id === "frieren")?.updatedAt;
    expect(typeof first).toBe("string");
    await new Promise(resolve => setTimeout(resolve, 5));
    expect(changeEntry("frieren", { favorite: true }).ok).toBe(true);
    const second = getStoreState().entries.find(entry => entry.id === "frieren")?.updatedAt;
    expect(typeof second).toBe("string");
    expect(second).not.toBe(first);
  });
});

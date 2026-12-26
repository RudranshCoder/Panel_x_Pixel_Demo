import { describe, expect, it } from "vitest";
import { ARCHIVE_KEY, LEGACY_ARCHIVE_KEY, loadArchive, migrateLegacyArchive, parseArchiveV3, requestPersistentStorage, saveArchive, storageStatusMessage } from "@/lib/storage";
import { MemoryStorage, baseEntry } from "@/lib/test-helpers";

function options() {
  return {
    knownCovers: new Map([["one", "https://example.com/one.jpg"]]),
    demoEntries: [baseEntry({ id: "demo-manhwa", title: "Demo Manhwa", type: "manhwa", total: 10, status: "in_progress", progress: 0, seasons: undefined })],
    fallbackYear: 2025,
  };
}

describe("archive storage", () => {
  it("returns empty when nothing is stored", () => {
    expect(loadArchive(new MemoryStorage(), options())).toEqual({ status: "empty" });
    expect(loadArchive(null, options())).toEqual({ status: "empty" });
  });

  it("saves and loads a versioned archive", () => {
    const storage = new MemoryStorage();
    const data = {
      entries: [baseEntry({ id: "saved-one" })],
      activity: [],
      preferences: { compact: true, reduceMotion: true },
      lastBackupAt: "2026-12-20T10:00:00.000Z",
    };
    const saved = saveArchive(storage, data);
    expect(saved.ok).toBe(true);
    const raw = JSON.parse(storage.getItem(ARCHIVE_KEY)!);
    expect(raw.version).toBe(3);
    const loaded = loadArchive(storage, options());
    expect(loaded.status).toBe("ok");
    if (loaded.status === "ok") {
      expect(loaded.source).toBe("v3");
      expect(loaded.data.entries[0].id).toBe("saved-one");
      expect(loaded.data.preferences).toEqual({ compact: true, reduceMotion: true });
      expect(loaded.data.lastBackupAt).toBe("2026-12-20T10:00:00.000Z");
    }
  });

  it("migrates the v2 preview format", () => {
    const legacy = {
      entries: [{
        id: "one", title: "One", type: "manhwa", status: "in_progress", progress: 2, total: 10,
        seasons: 3, score: null, favorite: true, year: 2020, genres: ["Action"], synopsis: "", art: "city",
      }],
      activity: [{ id: "a1", entryId: "one", title: "One", type: "manhwa", kind: "progress", detail: "Read", at: "2026-01-01T00:00:00.000Z" }],
      compact: true,
      reduceMotion: false,
      manhwaSeeded: true,
      manhuaSeeded: true,
      manhuaV2Seeded: true,
    };
    const storage = new MemoryStorage();
    storage.setItem(LEGACY_ARCHIVE_KEY, JSON.stringify(legacy));
    const loaded = loadArchive(storage, options());
    expect(loaded.status).toBe("ok");
    if (loaded.status === "ok") {
      expect(loaded.source).toBe("legacy");
      const entry = loaded.data.entries[0];
      expect(entry.volumes).toBe(3);
      expect(entry.seasons).toBeUndefined();
      expect(entry.cover).toEqual({ kind: "remote", url: "https://example.com/one.jpg" });
      expect(loaded.data.activity).toHaveLength(1);
      expect(loaded.data.preferences).toEqual({ compact: true, reduceMotion: false });
    }
    // Loading does not delete or overwrite the old saved copy.
    expect(storage.getItem(LEGACY_ARCHIVE_KEY)).not.toBeNull();
  });

  it("adds missing seeded shelves when the old flags say so", () => {
    const legacy = { entries: [], compact: false, reduceMotion: false, manhwaSeeded: false, manhuaSeeded: true, manhuaV2Seeded: true };
    const data = migrateLegacyArchive(legacy, options())!;
    expect(data.entries.map(entry => entry.id)).toContain("demo-manhwa");
  });

  it("reports corrupt or unsupported saved data without hiding it", () => {
    const storage = new MemoryStorage();
    storage.setItem(ARCHIVE_KEY, "{not json");
    const badJson = loadArchive(storage, options());
    expect(badJson.status).toBe("error");
    if (badJson.status === "error") expect(badJson.error).toContain("not valid JSON");
    expect(storage.getItem(ARCHIVE_KEY)).toBe("{not json");

    storage.setItem(ARCHIVE_KEY, JSON.stringify({ version: 99, entries: [] }));
    const wrongVersion = loadArchive(storage, options());
    expect(wrongVersion.status).toBe("error");
    if (wrongVersion.status === "error") expect(wrongVersion.error).toContain("version 99");

    storage.setItem(ARCHIVE_KEY, JSON.stringify({ version: 3, entries: [{ id: "" }], preferences: { compact: false, reduceMotion: false } }));
    const damaged = loadArchive(storage, options());
    expect(damaged.status).toBe("error");
    if (damaged.status === "error") expect(damaged.error).toContain("damaged");

    storage.setItem(ARCHIVE_KEY, JSON.stringify({ version: 3, entries: [], preferences: { compact: "yes", reduceMotion: false } }));
    expect(loadArchive(storage, options()).status).toBe("error");

    const badJournal = JSON.stringify({
      version: 3, entries: [], preferences: { compact: false, reduceMotion: false },
      activity: [{ id: "ok", entryId: "one", title: "One", type: "anime", kind: "progress", detail: "Read", at: "2026-01-01T00:00:00.000Z" }, { id: "bad" }],
    });
    storage.setItem(ARCHIVE_KEY, badJournal);
    const journal = loadArchive(storage, options());
    expect(journal.status).toBe("error");
    if (journal.status === "error") expect(journal.error).toContain("activity journal");
    expect(storage.getItem(ARCHIVE_KEY)).toBe(badJournal);
  });

  it("reports a failed write clearly and keeps memory usable", () => {
    const storage = new MemoryStorage();
    storage.failWrites = true;
    const quota = saveArchive(storage, { entries: [], activity: [], preferences: { compact: false, reduceMotion: false }, lastBackupAt: null });
    expect(quota.ok).toBe(false);
    if (!quota.ok) {
      expect(quota.status).toBe("save-failed");
      expect(quota.error).toContain("full");
    }
    storage.failWritesWith = "other";
    const other = saveArchive(storage, { entries: [], activity: [], preferences: { compact: false, reduceMotion: false }, lastBackupAt: null });
    expect(other.ok).toBe(false);
    if (!other.ok) expect(other.error).toContain("in memory only");
  });

  it("handles storage access errors without throwing", () => {
    const throwing = {
      getItem() { throw new Error("blocked"); },
      setItem() { throw new Error("blocked"); },
    };
    const loaded = loadArchive(throwing, options());
    expect(loaded.status).toBe("error");
    if (loaded.status === "error") expect(loaded.error).toContain("blocked access");
  });

  it("asks the browser for persistent storage and reports the result", async () => {
    expect(await requestPersistentStorage({ persist: async () => true })).toBe("granted");
    let asked = false;
    expect(await requestPersistentStorage({ persisted: async () => true, persist: async () => { asked = true; return false; } })).toBe("granted");
    expect(asked).toBe(false);
    expect(await requestPersistentStorage({ persist: async () => false })).toBe("denied");
    expect(await requestPersistentStorage({ persist: async () => { throw new Error("blocked"); } })).toBe("unsupported");
    expect(await requestPersistentStorage(null)).toBe("unsupported");
    expect(await requestPersistentStorage({})).toBe("unsupported");
  });

  it("saves and loads the backup-changed flag", () => {
    const storage = new MemoryStorage();
    const data = {
      entries: [], activity: [], preferences: { compact: false, reduceMotion: false },
      lastBackupAt: "2026-12-20T10:00:00.000Z", changedSinceBackup: true,
    };
    expect(saveArchive(storage, data).ok).toBe(true);
    const loaded = loadArchive(storage, options());
    expect(loaded.status).toBe("ok");
    if (loaded.status === "ok") expect(loaded.data.changedSinceBackup).toBe(true);
    const old = parseArchiveV3(JSON.stringify({ version: 3, entries: [], preferences: { compact: false, reduceMotion: false } }));
    if (old.status === "ok") expect(old.data.changedSinceBackup).toBe(false);
  });

  it("parses v3 directly and describes each storage state", () => {
    const parsed = parseArchiveV3(JSON.stringify({ version: 3, entries: [], preferences: { compact: false, reduceMotion: false } }));
    expect(parsed.status).toBe("ok");
    expect(storageStatusMessage("saved")).toBe("Saved on this device");
    expect(storageStatusMessage("save-failed")).toContain("memory only");
    expect(storageStatusMessage("corrupt")).toContain("could not be read");
    expect(storageStatusMessage("memory-only")).toContain("unavailable");
  });
});

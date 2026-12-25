import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Entry } from "@/types/library";
import { BACKUP_FORMAT, BACKUP_VERSION, applyBackup, createBackup, validateBackup, type BackupFile } from "@/lib/backup";
import { blobToDataUrl, getImage, listImageIds, putImageBlob, resetImageStoreForTests } from "@/lib/image-store";
import { baseEntry } from "@/lib/test-helpers";

function pngBlob(text = "image"): Blob {
  return new Blob([text], { type: "image/png" });
}

beforeEach(() => {
  resetImageStoreForTests();
  Object.assign(globalThis, { indexedDB: new IDBFactory() });
});

async function seed() {
  const cover = await putImageBlob(pngBlob("cover"), "cover.png");
  const panel = await putImageBlob(pngBlob("panel"), "panel.png");
  const entries: Entry[] = [
    baseEntry({ id: "one", type: "manga", title: "One", total: 50, seasons: undefined, volumes: 5, cover: { kind: "local", assetId: cover.id }, panel: { kind: "local", assetId: panel.id } }),
    baseEntry({ id: "two", title: "Two", cover: { kind: "local", assetId: cover.id } }),
    baseEntry({ id: "three", title: "Three", cover: { kind: "remote", url: "https://example.com/three.jpg" } }),
  ];
  const source = {
    entries,
    activity: [{ id: "act", entryId: "one", title: "One", type: "manga" as const, kind: "added" as const, detail: "Added to library", at: "2026-12-01T00:00:00.000Z" }],
    compact: true,
    reduceMotion: false,
  };
  return { cover, panel, entries, source };
}

describe("backup export", () => {
  it("exports entries, journal, preferences and deduplicated local images", async () => {
    const { source, cover, panel } = await seed();
    const backup = await createBackup(source);
    expect(backup.format).toBe(BACKUP_FORMAT);
    expect(backup.version).toBe(BACKUP_VERSION);
    expect(backup.assets.map(asset => asset.id).sort()).toEqual([cover.id, panel.id].sort());
    expect(backup.archive.entries).toHaveLength(3);
    expect(backup.archive.preferences).toEqual({ compact: true, reduceMotion: false });
    expect(validateBackup(JSON.parse(JSON.stringify(backup))).ok).toBe(true);
  });

  it("converts old base64 covers into backup images without changing the source entry", async () => {
    const memory = await blobToDataUrl(pngBlob("old-cover"));
    const entry = { ...baseEntry({ id: "old" }), cover: { kind: "remote" as const, url: memory } };
    const backup = await createBackup({ entries: [entry], activity: [], compact: false, reduceMotion: false });
    expect(backup.assets).toHaveLength(1);
    expect(backup.archive.entries[0].cover?.kind).toBe("local");
    expect(entry.cover?.kind).toBe("remote");
    expect(validateBackup(backup).ok).toBe(true);
  });

  it("stops with a clear error when a local image is missing", async () => {
    const entry = baseEntry({ id: "missing", title: "Missing Cover", cover: { kind: "local", assetId: "does-not-exist" } });
    await expect(createBackup({ entries: [entry], activity: [], compact: false, reduceMotion: false })).rejects.toThrow(/Missing Cover/);
  });
});

describe("backup validation", () => {
  async function validBackup(): Promise<BackupFile> {
    const { source } = await seed();
    return createBackup(source);
  }

  it("rejects files that are not archives or use another version", async () => {
    expect(validateBackup(null).ok).toBe(false);
    expect(validateBackup({}).ok).toBe(false);
    const backup = await validBackup();
    expect(validateBackup({ ...backup, format: "other" }).ok).toBe(false);
    const future = validateBackup({ ...backup, version: 2 });
    expect(future.ok).toBe(false);
    if (!future.ok) expect(future.errors[0]).toContain("version 2");
    expect(validateBackup({ ...backup, exportedAt: "not a date" }).ok).toBe(false);
  });

  it("rejects malformed entries and broken image links", async () => {
    const backup = await validBackup();
    const badEntry = { ...backup, archive: { ...backup.archive, entries: [...backup.archive.entries, { ...backup.archive.entries[0], title: "" }] } };
    expect(validateBackup(badEntry).ok).toBe(false);
    const duplicate = { ...backup, archive: { ...backup.archive, entries: [backup.archive.entries[0], backup.archive.entries[0]] } };
    expect(validateBackup(duplicate).ok).toBe(false);
    const missingImage = {
      ...backup,
      archive: { ...backup.archive, entries: [baseEntry({ id: "x", cover: { kind: "local", assetId: "not-in-file" } })] },
    };
    const result = validateBackup(missingImage);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors[0]).toContain("missing");
  });

  it("rejects unsafe images and damaged activity", async () => {
    const backup = await validBackup();
    const svgAsset = {
      ...backup,
      assets: [...backup.assets, { id: "bad", type: "image/svg+xml", name: "bad.svg", dataUrl: "data:image/svg+xml;base64,PHN2Zz4=" }],
    };
    expect(validateBackup(svgAsset).ok).toBe(false);
    const fakePng = {
      ...backup,
      assets: [...backup.assets, { id: "bad", type: "image/png", name: "bad.png", dataUrl: "data:image/png;base64,not-base64!!!" }],
    };
    expect(validateBackup(fakePng).ok).toBe(false);
    const badActivity = { ...backup, archive: { ...backup.archive, activity: [{ id: "x" }] } };
    expect(validateBackup(badActivity).ok).toBe(false);
    const badPreferences = { ...backup, archive: { ...backup.archive, preferences: { compact: "yes", reduceMotion: false } } };
    expect(validateBackup(badPreferences).ok).toBe(false);
  });
});

describe("backup import", () => {
  it("stages images, commits remapped entries, and cleans up old unused images", async () => {
    const { source, cover } = await seed();
    const backup = await createBackup(source);
    const oldOnly = await putImageBlob(pngBlob("old-archive-only"), "old.png");
    const commit = vi.fn((payload: unknown) => { void payload; return { ok: true as const }; });
    const result = await applyBackup(backup, commit);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(commit).toHaveBeenCalledTimes(1);
    expect(result.imageCount).toBe(2);

    const committed = commit.mock.calls[0][0] as unknown as { entries: Entry[]; preferences: { compact: boolean } };
    expect(committed.preferences.compact).toBe(true);
    const first = committed.entries[0].cover;
    const second = committed.entries[1].cover;
    expect(first?.kind).toBe("local");
    expect(second?.kind).toBe("local");
    if (first?.kind === "local" && second?.kind === "local") {
      expect(first.assetId).toBe(second.assetId);
      expect(first.assetId).not.toBe(cover.id);
      expect(await getImage(first.assetId)).not.toBeNull();
    }
    const panelRef = committed.entries[0].panel;
    if (panelRef?.kind === "local") expect(await getImage(panelRef.assetId)).not.toBeNull();
    // Old archive images and the old copy of the imported images are removed after the commit.
    expect(await getImage(cover.id)).toBeNull();
    expect(await getImage(oldOnly.id)).toBeNull();
    expect((await listImageIds()).length).toBe(2);
  });

  it("keeps the old archive and removes staged images when the commit fails", async () => {
    const { source } = await seed();
    const backup = await createBackup(source);
    const before = (await listImageIds()).sort();
    const result = await applyBackup(backup, () => ({ ok: false, error: "Browser storage is full. Export a backup, then remove some titles or local images." }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("storage is full");
    expect((await listImageIds()).sort()).toEqual(before);
  });

  it("does not stage anything for invalid backups", async () => {
    const commit = vi.fn((payload: unknown) => { void payload; return { ok: true as const }; });
    const before = await listImageIds();
    const result = await applyBackup({ format: BACKUP_FORMAT, version: BACKUP_VERSION } as unknown as BackupFile, commit);
    expect(result.ok).toBe(false);
    expect(commit).not.toHaveBeenCalled();
    expect(await listImageIds()).toEqual(before);
  });

  it("handles an empty archive backup", async () => {
    const backup = await createBackup({ entries: [], activity: [], compact: false, reduceMotion: true });
    const commit = vi.fn((payload: unknown) => { void payload; return { ok: true as const }; });
    const result = await applyBackup(backup, commit);
    expect(result.ok).toBe(true);
    const payload = commit.mock.calls[0][0] as unknown as { entries: Entry[]; preferences: { reduceMotion: boolean } };
    expect(payload.entries).toEqual([]);
    expect(payload.preferences.reduceMotion).toBe(true);
  });
});

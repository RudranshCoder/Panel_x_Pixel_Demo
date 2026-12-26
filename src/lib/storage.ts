import type { ActivityItem, Entry } from "@/types/library";
import { normalizeActivity, normalizeActivityItem, normalizeEntry } from "@/lib/validation";

export const ARCHIVE_KEY = "panel-pixel-archive-v3";
export const LEGACY_ARCHIVE_KEY = "panel-pixel-demo-v2";
export const ARCHIVE_VERSION = 3;

export type Preferences = { compact: boolean; reduceMotion: boolean };

export type ArchiveData = {
  entries: Entry[];
  activity: ActivityItem[];
  preferences: Preferences;
  lastBackupAt: string | null;
  changedSinceBackup?: boolean;
};

export type StoredArchive = ArchiveData & { version: typeof ARCHIVE_VERSION };

export type StorageLike = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

export type MigrationOptions = {
  knownCovers: Map<string, string>;
  demoEntries: Entry[];
  fallbackYear?: number;
};

export type LoadOutcome =
  | { status: "empty" }
  | { status: "ok"; source: "v3" | "legacy"; data: ArchiveData }
  | { status: "error"; error: string };

export type SaveOutcome =
  | { ok: true; status: "saved"; savedAt: string }
  | { ok: false; status: "save-failed"; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export type PersistentStorageStatus = "granted" | "denied" | "unsupported";
export type StorageManagerLike = {
  persist?: () => Promise<boolean>;
  persisted?: () => Promise<boolean>;
};

/** Asks the browser to keep this site's data unless the user clears it. */
export async function requestPersistentStorage(manager?: StorageManagerLike | null): Promise<PersistentStorageStatus> {
  let store = manager;
  if (store === undefined) {
    try {
      store = typeof navigator !== "undefined" && navigator.storage ? navigator.storage : null;
    } catch {
      store = null;
    }
  }
  if (!store || typeof store.persist !== "function") return "unsupported";
  try {
    if (typeof store.persisted === "function" && await store.persisted()) return "granted";
    return (await store.persist()) ? "granted" : "denied";
  } catch {
    return "unsupported";
  }
}

export function getBrowserStorage(): StorageLike | null {
  if (typeof window === "undefined") return null;
  try {
    const storage = window.localStorage;
    if (!storage) return null;
    return storage;
  } catch {
    return null;
  }
}

/** Reads the previous v2 preview state and converts it to the v3 archive format. */
export function migrateLegacyArchive(raw: unknown, options: MigrationOptions): ArchiveData | null {
  if (!isRecord(raw)) return null;
  if (!Array.isArray(raw.entries)) return null;
  const fallbackYear = options.fallbackYear ?? 2025;
  const entries: Entry[] = [];
  for (const item of raw.entries) {
    const normalized = normalizeEntry(item, fallbackYear);
    if (!normalized) return null;
    if (normalized.cover === undefined) {
      const cover = options.knownCovers.get(normalized.id);
      normalized.cover = cover ? { kind: "remote", url: cover } : null;
    }
    entries.push(normalized);
  }

  const existingIds = () => new Set(entries.map(entry => entry.id));
  if (raw.manhwaSeeded === false) {
    const ids = existingIds();
    for (const entry of options.demoEntries) {
      if (entry.type === "manhwa" && !ids.has(entry.id)) entries.push(entry);
    }
  }
  if (raw.manhuaSeeded === false || raw.manhuaV2Seeded === false) {
    const ids = existingIds();
    for (const entry of options.demoEntries) {
      if (entry.type === "manhua" && !ids.has(entry.id)) entries.push(entry);
    }
  }

  return {
    entries,
    activity: normalizeActivity(raw.activity),
    preferences: {
      compact: typeof raw.compact === "boolean" ? raw.compact : false,
      reduceMotion: typeof raw.reduceMotion === "boolean" ? raw.reduceMotion : false,
    },
    lastBackupAt: null,
    changedSinceBackup: false,
  };
}

export function parseArchiveV3(rawText: string, fallbackYear = 2025): LoadOutcome {
  let parsed: unknown;
  try { parsed = JSON.parse(rawText); } catch {
    return { status: "error", error: "The saved archive is not valid JSON. The saved copy was not changed." };
  }
  if (!isRecord(parsed)) return { status: "error", error: "The saved archive has an unknown format. The saved copy was not changed." };
  if (parsed.version !== ARCHIVE_VERSION) {
    return { status: "error", error: `The saved archive uses version ${String(parsed.version ?? "unknown")}, but this app reads version ${ARCHIVE_VERSION}. The saved copy was not changed.` };
  }
  if (!Array.isArray(parsed.entries)) return { status: "error", error: "The saved archive has no title list. The saved copy was not changed." };
  const entries: Entry[] = [];
  for (let index = 0; index < parsed.entries.length; index += 1) {
    const entry = normalizeEntry(parsed.entries[index], fallbackYear);
    if (!entry) return { status: "error", error: `Title ${index + 1} in the saved archive is damaged. The saved copy was not changed.` };
    entries.push(entry);
  }
  if (!isRecord(parsed.preferences) || typeof parsed.preferences.compact !== "boolean" || typeof parsed.preferences.reduceMotion !== "boolean") {
    return { status: "error", error: "The saved archive preferences are damaged. The saved copy was not changed." };
  }
  const activity: ActivityItem[] = [];
  if (parsed.activity !== undefined) {
    if (!Array.isArray(parsed.activity)) {
      return { status: "error", error: "The saved activity journal is damaged. The saved copy was not changed." };
    }
    for (const raw of parsed.activity) {
      const item = normalizeActivityItem(raw);
      if (!item) return { status: "error", error: "The saved activity journal is damaged. The saved copy was not changed." };
      activity.push(item);
    }
  }
  return {
    status: "ok",
    source: "v3",
    data: {
      entries,
      activity,
      preferences: { compact: parsed.preferences.compact, reduceMotion: parsed.preferences.reduceMotion },
      lastBackupAt: typeof parsed.lastBackupAt === "string" ? parsed.lastBackupAt : null,
      changedSinceBackup: parsed.changedSinceBackup === true,
    },
  };
}

export function loadArchive(storage: StorageLike | null, options: MigrationOptions): LoadOutcome {
  if (!storage) return { status: "empty" };
  let v3Raw: string | null;
  let legacyRaw: string | null;
  try {
    v3Raw = storage.getItem(ARCHIVE_KEY);
    legacyRaw = v3Raw === null ? storage.getItem(LEGACY_ARCHIVE_KEY) : null;
  } catch {
    return { status: "error", error: "The browser blocked access to local storage. The saved archive was not changed." };
  }
  if (v3Raw !== null) return parseArchiveV3(v3Raw, options.fallbackYear);
  if (legacyRaw !== null) {
    let parsed: unknown;
    try { parsed = JSON.parse(legacyRaw); } catch {
      return { status: "error", error: "The older saved archive is not valid JSON. The saved copy was not changed." };
    }
    const data = migrateLegacyArchive(parsed, options);
    if (!data) return { status: "error", error: "The older saved archive could not be converted safely. The saved copy was not changed." };
    return { status: "ok", source: "legacy", data };
  }
  return { status: "empty" };
}

export function serializeArchive(data: ArchiveData): string {
  const stored: StoredArchive = { version: ARCHIVE_VERSION, ...data };
  return JSON.stringify(stored);
}

export function saveArchive(storage: StorageLike | null, data: ArchiveData): SaveOutcome {
  if (!storage) return { ok: false, status: "save-failed", error: "Browser storage is not available. Changes stay in this tab only." };
  try {
    storage.setItem(ARCHIVE_KEY, serializeArchive(data));
    return { ok: true, status: "saved", savedAt: new Date().toISOString() };
  } catch (error) {
    const name = isRecord(error) && typeof error.name === "string" ? error.name : "";
    const code = isRecord(error) && typeof error.code === "number" ? error.code : 0;
    const quota = name === "QuotaExceededError" || name === "NS_ERROR_DOM_QUOTA_REACHED" || code === 22 || code === 1014 || (error instanceof Error && /quota/i.test(error.message));
    return {
      ok: false,
      status: "save-failed",
      error: quota
        ? "Browser storage is full. Export a backup, then remove some titles or local images."
        : "Could not save to browser storage. Changes are in memory only.",
    };
  }
}

export function storageStatusMessage(status: string, detail?: string | null): string {
  if (status === "saved") return "Saved on this device";
  if (status === "memory-only") return detail || "Browser storage is unavailable. Changes stay in this tab only.";
  if (status === "corrupt") return detail || "Saved data could not be read. The saved copy was not changed.";
  if (status === "save-failed") return detail || "Save failed. Changes are in memory only.";
  return detail || "Storage status is unknown.";
}

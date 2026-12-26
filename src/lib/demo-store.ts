"use client";
import { useSyncExternalStore } from "react";
import { catalogEntries, discoverEntries } from "@/data/catalog";
import { demoEntries } from "@/data/demo";
import type { ActivityItem, ActivityKind, ActivityUndo, Entry, Status } from "@/types/library";
import { unit, isStatus, statusLabels } from "@/types/library";
import { legacyImageRefs, validateEntryInput } from "@/lib/validation";
import { completionIsNew, planTransition } from "@/lib/status-rules";
import {
  ARCHIVE_KEY, getBrowserStorage, loadArchive, parseArchiveV3, requestPersistentStorage, saveArchive,
  serializeArchive, storageStatusMessage,
  type ArchiveData, type MigrationOptions, type PersistentStorageStatus, type StorageLike,
} from "@/lib/storage";
import { migrateLegacyImages, releaseUnusedImages } from "@/lib/image-store";
import { applyBackup, type BackupFile } from "@/lib/backup";

export type PersistenceStatus = "saved" | "memory-only" | "save-failed" | "corrupt";
export type StorageState = { status: PersistenceStatus; message: string; lastSavedAt: string | null };
export type SaveResult = { ok: boolean; status: PersistenceStatus; error?: string; savedAt?: string };

export type PersistentStorageState = PersistentStorageStatus | "unknown";

export type DemoState = {
  entries: Entry[];
  activity: ActivityItem[];
  compact: boolean;
  reduceMotion: boolean;
  lastBackupAt: string | null;
  changedSinceBackup: boolean;
  persistentStorage: PersistentStorageState;
  hydrated: boolean;
  storage: StorageState;
};

const seedActivity: ActivityItem[] = [
  { id: "seed-1", entryId: "frieren", title: "Frieren: Beyond Journey's End", type: "anime", kind: "progress", detail: "Watched episode 12 of 28", at: "2026-12-18T20:10:00.000Z" },
  { id: "seed-2", entryId: "tower-of-god", title: "Tower of God", type: "manhwa", kind: "progress", detail: "Read chapter 520 of 600", at: "2026-12-17T22:40:00.000Z" },
  { id: "seed-3", entryId: "vinland-saga-manga", title: "Vinland Saga", type: "manga", kind: "progress", detail: "Read chapter 180 of 220", at: "2026-12-16T19:05:00.000Z" },
  { id: "seed-4", entryId: "monster", title: "Monster", type: "manga", kind: "completed", detail: "Finished 162 chapters", at: "2026-12-14T21:15:00.000Z" },
  { id: "seed-5", entryId: "jujutsu-kaisen", title: "Jujutsu Kaisen", type: "anime", kind: "progress", detail: "Watched episode 14 of 24", at: "2026-12-12T18:30:00.000Z" },
  { id: "seed-6", entryId: "solo-leveling", title: "Solo Leveling", type: "manhwa", kind: "added", detail: "Added to library", at: "2026-12-10T15:00:00.000Z" },
];

const initialStorage: StorageState = { status: "saved", message: storageStatusMessage("saved"), lastSavedAt: null };
const initial: DemoState = {
  entries: demoEntries, activity: seedActivity, compact: false, reduceMotion: false,
  lastBackupAt: null, changedSinceBackup: false, persistentStorage: "unknown", hydrated: false, storage: initialStorage,
};

let snapshot: DemoState = initial;
let initialized = false;
let corrupted = false;
let storage: StorageLike | null = null;
let hydratePromise: Promise<void> | null = null;
let lastSyncedRaw: string | null = null;
let storageListenerAttached = false;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
function notify() { listeners.forEach(listener => listener()); }
function getSnapshot() { return snapshot; }
function getServerSnapshot() { return initial; }

export function useDemoStore() { return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot); }

function migrationOptions(): MigrationOptions {
  const knownCovers = new Map<string, string>();
  for (const entry of [...catalogEntries, ...discoverEntries]) {
    if (entry.cover && entry.cover.kind === "remote") knownCovers.set(entry.id, entry.cover.url);
  }
  return { knownCovers, demoEntries, fallbackYear: new Date().getFullYear() };
}

function buildArchive(state: DemoState): ArchiveData {
  return {
    entries: state.entries,
    activity: state.activity,
    preferences: { compact: state.compact, reduceMotion: state.reduceMotion },
    lastBackupAt: state.lastBackupAt,
    changedSinceBackup: state.changedSinceBackup,
  };
}

export type BackupReminder = "none" | "no-backup" | "changed";

/** Tells whether the archive needs a backup export. */
export function getBackupReminder(state: Pick<DemoState, "entries" | "activity" | "lastBackupAt" | "changedSinceBackup">): BackupReminder {
  if (!state.entries.length && !state.activity.length) return "none";
  if (!state.lastBackupAt) return "no-backup";
  return state.changedSinceBackup ? "changed" : "none";
}

function withStorage(state: DemoState, result: SaveResult, savedAt?: string): DemoState {
  const status: PersistenceStatus = result.ok ? "saved" : (result.status === "corrupt" ? "corrupt" : result.status);
  const message = result.ok
    ? storageStatusMessage("saved")
    : result.error || storageStatusMessage(status);
  return {
    ...state,
    storage: {
      status,
      message,
      lastSavedAt: result.ok ? (savedAt ?? new Date().toISOString()) : state.storage.lastSavedAt,
    },
  };
}

function persist(state: DemoState, allowOverwrite = false): SaveResult {
  if (corrupted && !allowOverwrite) {
    return { ok: false, status: "corrupt", error: snapshot.storage.message };
  }
  if (!storage) {
    return { ok: false, status: "memory-only", error: "Browser storage is unavailable. Changes stay in this tab only." };
  }
  const archive = buildArchive(state);
  const result = saveArchive(storage, archive);
  if (!result.ok) return { ok: false, status: "save-failed", error: result.error };
  lastSyncedRaw = serializeArchive(archive);
  return { ok: true, status: "saved", savedAt: result.savedAt };
}

function commit(next: DemoState, result: SaveResult, notifyNow = true): SaveResult {
  snapshot = withStorage(next, result, result.savedAt);
  if (notifyNow) notify();
  if (result.ok) void releaseUnusedImages(snapshot.entries).catch(() => undefined);
  return result;
}

function applyArchiveRaw(raw: string): boolean {
  if (!storage || !initialized || corrupted) return false;
  if (raw === lastSyncedRaw) return false;
  const outcome = parseArchiveV3(raw, migrationOptions().fallbackYear);
  if (outcome.status !== "ok") return false;
  lastSyncedRaw = raw;
  const data = outcome.data;
  snapshot = {
    ...snapshot,
    entries: data.entries,
    activity: data.activity,
    compact: data.preferences.compact,
    reduceMotion: data.preferences.reduceMotion,
    lastBackupAt: data.lastBackupAt,
    changedSinceBackup: data.changedSinceBackup ?? false,
  };
  notify();
  void releaseUnusedImages(snapshot.entries).catch(() => undefined);
  return true;
}

/** Reads the newest saved copy when another tab changed it. */
function refreshFromStorage(): boolean {
  if (!storage || !initialized || corrupted) return false;
  let raw: string | null;
  try {
    raw = storage.getItem(ARCHIVE_KEY);
  } catch {
    return false;
  }
  if (raw === null) return false;
  return applyArchiveRaw(raw);
}

/** Applies archive text saved by another open tab. Returns true when this tab changed. */
export function syncFromOtherTab(key: string | null, newValue: string | null): boolean {
  if (key !== ARCHIVE_KEY || newValue === null) return false;
  return applyArchiveRaw(newValue);
}

function handleStorageEvent(event: StorageEvent) {
  syncFromOtherTab(event.key, event.newValue);
}

function attachStorageListener() {
  if (storageListenerAttached) return;
  if (typeof window === "undefined" || typeof window.addEventListener !== "function") return;
  window.addEventListener("storage", handleStorageEvent);
  storageListenerAttached = true;
}

async function hydrate(): Promise<void> {
  const browserStorage = getBrowserStorage();
  if (!browserStorage) {
    initialized = true;
    snapshot = {
      ...initial,
      entries: demoEntries,
      activity: seedActivity,
      hydrated: true,
      storage: {
        status: "memory-only",
        message: "Browser storage is unavailable. Changes stay in this tab only.",
        lastSavedAt: null,
      },
    };
    notify();
    return;
  }
  storage = browserStorage;
  attachStorageListener();
  const outcome = loadArchive(storage, migrationOptions());
  if (outcome.status === "error") {
    corrupted = true;
    initialized = true;
    snapshot = {
      ...initial,
      entries: [],
      activity: [],
      hydrated: true,
      storage: { status: "corrupt", message: outcome.error, lastSavedAt: null },
    };
    notify();
    return;
  }
  if (outcome.status === "empty") {
    initialized = true;
    snapshot = { ...initial, entries: demoEntries, activity: seedActivity, hydrated: true, storage: { ...initialStorage } };
    notify();
    return;
  }

  const data = outcome.data;
  initialized = true;
  try {
    lastSyncedRaw = storage.getItem(ARCHIVE_KEY);
  } catch {
    lastSyncedRaw = null;
  }
  snapshot = {
    ...snapshot,
    entries: data.entries,
    activity: data.activity,
    compact: data.preferences.compact,
    reduceMotion: data.preferences.reduceMotion,
    lastBackupAt: data.lastBackupAt,
    changedSinceBackup: data.changedSinceBackup ?? false,
    hydrated: true,
    storage: { ...initialStorage },
  };
  notify();

  const legacy = legacyImageRefs(snapshot.entries);
  let migrated = false;
  if (legacy.length) {
    let migration: Awaited<ReturnType<typeof migrateLegacyImages>>;
    try {
      migration = await migrateLegacyImages(snapshot.entries);
    } catch (error) {
      migration = { entries: snapshot.entries, moved: 0, errors: [error instanceof Error ? error.message : "Image storage failed."] };
    }
    if (migration.moved > 0) {
      snapshot = { ...snapshot, entries: migration.entries };
      migrated = true;
      notify();
    }
    if (migration.errors.length) {
      snapshot = {
        ...snapshot,
        storage: {
          status: "save-failed",
          message: `Some old images could not be moved to local image storage. ${migration.errors[0]} The original saved archive was not changed.`,
          lastSavedAt: null,
        },
      };
      notify();
      return;
    }
  }

  if (outcome.source === "legacy" || migrated) {
    const result = persist(snapshot);
    if (!result.ok) {
      snapshot = withStorage(snapshot, result);
      notify();
      return;
    }
    snapshot = withStorage(snapshot, result, result.savedAt);
    notify();
    void releaseUnusedImages(snapshot.entries).catch(() => undefined);
  }
}

export function initStore(): Promise<void> {
  if (!hydratePromise) hydratePromise = hydrate().catch(error => {
    const message = error instanceof Error ? error.message : "The archive could not be loaded.";
    corrupted = true;
    initialized = true;
    snapshot = {
      ...initial,
      entries: [],
      activity: [],
      hydrated: true,
      storage: { status: "corrupt", message, lastSavedAt: null },
    };
    notify();
  }).then(async () => {
    const persistentStorage = await requestPersistentStorage();
    snapshot = { ...snapshot, persistentStorage };
    notify();
  });
  return hydratePromise;
}

export function updateDemo(update: (state: DemoState) => DemoState): SaveResult {
  if (!initialized) {
    return { ok: false, status: "memory-only", error: "The archive is still loading. Try again in a moment." };
  }
  refreshFromStorage();
  const next = update(snapshot);
  const dataChanged = next.entries !== snapshot.entries || next.activity !== snapshot.activity;
  const stamped = dataChanged ? { ...next, changedSinceBackup: true } : next;
  const result = persist(stamped);
  return commit(stamped, result);
}

export function resetDemo(): SaveResult {
  if (!initialized) {
    return { ok: false, status: "memory-only", error: "The archive is still loading. Try again in a moment." };
  }
  const next: DemoState = {
    ...initial,
    entries: [...demoEntries],
    activity: [...seedActivity],
    compact: false,
    reduceMotion: false,
    lastBackupAt: null,
    changedSinceBackup: true,
    persistentStorage: snapshot.persistentStorage,
    hydrated: true,
  };
  const wasCorrupted = corrupted;
  corrupted = false;
  const result = persist(next);
  if (!result.ok && wasCorrupted) corrupted = true;
  return commit(next, result);
}

export function newActivity(entry: Pick<Entry, "id" | "title" | "type">, kind: ActivityKind, detail: string, undo?: ActivityUndo): ActivityItem {
  const id = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return { id, entryId: entry.id, title: entry.title, type: entry.type, kind, detail, at: new Date().toISOString(), ...(undo ? { undo } : {}) };
}

export function pushActivity(state: DemoState, ...items: ActivityItem[]): DemoState {
  return { ...state, activity: [...items, ...state.activity] };
}

export function undoActivity(activityId: string): SaveResult {
  return updateDemo(state => {
    const item = state.activity.find(entry => entry.id === activityId);
    const undo = item?.undo;
    if (!item || !undo || !isStatus(undo.status)) return state;
    const target = state.entries.find(entry => entry.id === item.entryId);
    if (!target) return state;
    const progress = Math.max(0, Math.min(target.total, Math.trunc(undo.progress)));
    let status: Status = undo.status;
    let nextProgress = progress;
    if (status === "completed") nextProgress = target.total;
    if (status === "planned") nextProgress = 0;
    if (status === "in_progress" && nextProgress >= target.total) { status = "completed"; nextProgress = target.total; }
    return {
      ...state,
      entries: state.entries.map(entry => entry.id === item.entryId ? { ...entry, progress: nextProgress, status, updatedAt: new Date().toISOString() } : entry),
      activity: state.activity.filter(entry => entry.id !== activityId),
    };
  });
}

export type ChangeResult = { ok: true; save: SaveResult } | { ok: false; error: string };

/** Applies validated entry changes, shared status rules, and one journal item. */
export function changeEntry(id: string, changes: Partial<Entry>, options: { confirmed?: boolean } = {}): ChangeResult {
  refreshFromStorage();
  const current = snapshot;
  const previous = current.entries.find(entry => entry.id === id);
  if (!previous) return { ok: false, error: "This title is no longer in your archive." };
  const desired = {
    status: changes.status ?? previous.status,
    progress: changes.progress ?? previous.progress,
    total: changes.total ?? previous.total,
  };
  const plan = planTransition(previous, desired);
  if (!plan.ok) return { ok: false, error: plan.error };
  if (plan.requiresConfirm && !options.confirmed) return { ok: false, error: plan.requiresConfirm.message };
  const validated = validateEntryInput({
    ...previous,
    ...changes,
    status: plan.status,
    progress: plan.progress,
    total: plan.total,
  });
  if (!validated.ok) return { ok: false, error: validated.errors[0] };
  const next = { ...validated.value, updatedAt: new Date().toISOString() };
  const undo = { progress: previous.progress, status: previous.status };
  let result: DemoState = { ...current, entries: current.entries.map(entry => entry.id === id ? next : entry) };
  if (completionIsNew(previous, next)) {
    result = pushActivity(result, newActivity(next, "completed", `Finished ${next.total} ${unit(next.type)}`, undo));
  } else if (next.progress !== previous.progress) {
    const delta = next.progress - previous.progress;
    result = pushActivity(result, newActivity(next, "progress", `${delta > 0 ? "+" : ""}${delta} ${unit(next.type)} · now at ${next.progress} / ${next.total}`, undo));
  } else if (next.status !== previous.status) {
    result = pushActivity(result, newActivity(next, "status", `Status changed to ${statusLabels[next.status]}`, undo));
  }
  const save = updateDemo(() => result);
  return { ok: true, save };
}

export function markBackup(): SaveResult {
  const at = new Date().toISOString();
  return updateDemo(state => ({ ...state, lastBackupAt: at, changedSinceBackup: false }));
}

export function restoreBackup(backup: BackupFile): Promise<{ ok: true; imageCount: number } | { ok: false; error: string }> {
  return applyBackup(backup, payload => {
    if (!storage) return { ok: false, error: "Browser storage is unavailable, so the backup cannot be saved." };
    const next: DemoState = {
      ...snapshot,
      entries: payload.entries,
      activity: payload.activity,
      compact: payload.preferences.compact,
      reduceMotion: payload.preferences.reduceMotion,
      lastBackupAt: null,
      changedSinceBackup: false,
      hydrated: true,
    };
    const result = persist(next, true);
    if (!result.ok) return { ok: false, error: result.error || "Could not save the imported archive." };
    corrupted = false;
    snapshot = withStorage(next, result, result.savedAt);
    notify();
    return { ok: true };
  }).then(result => result.ok
    ? { ok: true as const, imageCount: result.imageCount }
    : { ok: false as const, error: result.error });
}

/** Test helper: clears the in-memory store state. */
export function getStoreState(): DemoState { return snapshot; }

export function resetStoreForTests(): void {
  snapshot = initial;
  initialized = false;
  corrupted = false;
  storage = null;
  hydratePromise = null;
  lastSyncedRaw = null;
  storageListenerAttached = false;
  listeners.clear();
}

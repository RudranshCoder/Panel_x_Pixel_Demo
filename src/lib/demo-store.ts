"use client";
import { useSyncExternalStore } from "react";
import { demoEntries } from "@/data/demo";
import type { ActivityItem, ActivityKind, ActivityUndo, Entry, Status } from "@/types/library";
import { unit, isStatus, statusLabels } from "@/types/library";
import { validateEntryInput } from "@/lib/validation";
import { completionIsNew, planTransition } from "@/lib/status-rules";
import { releaseUnusedImages } from "@/lib/image-store";
import { applyBackup, type BackupFile } from "@/lib/backup";

export const THEME_KEY = "panel-pixel-theme";

export type SaveResult = { ok: true } | { ok: false; error: string };

export type ThemePreference = "dark" | "light" | "system";

export type DemoState = {
  entries: Entry[];
  activity: ActivityItem[];
  compact: boolean;
  reduceMotion: boolean;
  theme: ThemePreference;
  lastBackupAt: string | null;
  changedSinceBackup: boolean;
  hydrated: boolean;
  lastSavedAt: string | null;
};

const seedActivity: ActivityItem[] = [
  { id: "seed-1", entryId: "frieren", title: "Frieren: Beyond Journey's End", type: "anime", kind: "progress", detail: "Watched episode 12 of 28", at: "2026-12-18T20:10:00.000Z" },
  { id: "seed-2", entryId: "tower-of-god", title: "Tower of God", type: "manhwa", kind: "progress", detail: "Read chapter 520 of 600", at: "2026-12-17T22:40:00.000Z" },
  { id: "seed-3", entryId: "vinland-saga-manga", title: "Vinland Saga", type: "manga", kind: "progress", detail: "Read chapter 180 of 220", at: "2026-12-16T19:05:00.000Z" },
  { id: "seed-4", entryId: "monster", title: "Monster", type: "manga", kind: "completed", detail: "Finished 162 chapters", at: "2026-12-14T21:15:00.000Z" },
  { id: "seed-5", entryId: "jujutsu-kaisen", title: "Jujutsu Kaisen", type: "anime", kind: "progress", detail: "Watched episode 14 of 24", at: "2026-12-12T18:30:00.000Z" },
  { id: "seed-6", entryId: "solo-leveling", title: "Solo Leveling", type: "manhwa", kind: "added", detail: "Added to library", at: "2026-12-10T15:00:00.000Z" },
];

const initial: DemoState = {
  entries: demoEntries, activity: seedActivity, compact: false, reduceMotion: false, theme: "dark",
  lastBackupAt: null, changedSinceBackup: false, hydrated: false, lastSavedAt: null,
};

let snapshot: DemoState = initial;
let initialized = false;
let hydratePromise: Promise<void> | null = null;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
function notify() { listeners.forEach(listener => listener()); }
function getSnapshot() { return snapshot; }
function getServerSnapshot() { return initial; }

export function useDemoStore() { return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot); }

export type BackupReminder = "none" | "no-backup" | "changed";

/** Tells whether the archive needs a backup export. */
export function getBackupReminder(state: Pick<DemoState, "entries" | "activity" | "lastBackupAt" | "changedSinceBackup">): BackupReminder {
  if (!state.entries.length && !state.activity.length) return "none";
  if (!state.lastBackupAt) return "no-backup";
  return state.changedSinceBackup ? "changed" : "none";
}

/** Only the theme choice is kept in browser storage. Titles and progress are never saved there. */
function readStoredTheme(): ThemePreference {
  try {
    const stored = typeof window !== "undefined" ? window.localStorage.getItem(THEME_KEY) : null;
    if (stored === "dark" || stored === "light" || stored === "system") return stored;
  } catch { /* Browser storage can be blocked. */ }
  return "dark";
}

function saveStoredTheme(theme: ThemePreference) {
  try {
    if (typeof window !== "undefined") window.localStorage.setItem(THEME_KEY, theme);
  } catch { /* Browser storage can be blocked. */ }
}

function commit(next: DemoState, notifyNow = true): SaveResult {
  if (next.theme !== snapshot.theme) saveStoredTheme(next.theme);
  snapshot = { ...next, lastSavedAt: new Date().toISOString() };
  if (notifyNow) notify();
  void releaseUnusedImages(snapshot.entries).catch(() => undefined);
  return { ok: true };
}

async function hydrate(): Promise<void> {
  initialized = true;
  snapshot = { ...initial, entries: demoEntries, activity: seedActivity, theme: readStoredTheme(), hydrated: true };
  notify();
  // Remove images left from an earlier visit so the demo starts clean.
  void releaseUnusedImages(snapshot.entries).catch(() => undefined);
}

export function initStore(): Promise<void> {
  if (!hydratePromise) hydratePromise = hydrate();
  return hydratePromise;
}

export function updateDemo(update: (state: DemoState) => DemoState): SaveResult {
  if (!initialized) return { ok: false, error: "The demo is still loading. Try again in a moment." };
  const next = update(snapshot);
  const dataChanged = next.entries !== snapshot.entries || next.activity !== snapshot.activity;
  const stamped = dataChanged ? { ...next, changedSinceBackup: true } : next;
  return commit(stamped);
}

export function resetDemo(): SaveResult {
  if (!initialized) return { ok: false, error: "The demo is still loading. Try again in a moment." };
  const next: DemoState = { ...initial, entries: [...demoEntries], activity: [...seedActivity], hydrated: true };
  return commit(next);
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

export type ChangeResult = { ok: true } | { ok: false; error: string };

/** Applies validated entry changes, shared status rules, and one journal item. */
export function changeEntry(id: string, changes: Partial<Entry>, options: { confirmed?: boolean } = {}): ChangeResult {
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
  return save.ok ? { ok: true } : { ok: false, error: save.error };
}

export function markBackup(): SaveResult {
  const at = new Date().toISOString();
  return updateDemo(state => ({ ...state, lastBackupAt: at, changedSinceBackup: false }));
}

export function restoreBackup(backup: BackupFile): Promise<{ ok: true; imageCount: number } | { ok: false; error: string }> {
  return applyBackup(backup, payload => {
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
    snapshot = { ...next, lastSavedAt: new Date().toISOString() };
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
  hydratePromise = null;
  listeners.clear();
}

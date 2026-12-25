import type { ActivityItem, ArtworkRef, Entry } from "@/types/library";
import type { Preferences } from "@/lib/storage";
import { ENTRY_LIMITS, isLegacyImageDataUrl, normalizeActivityItem, validateEntryInput, type ValidationResult } from "@/lib/validation";
import {
  ALLOWED_IMAGE_TYPES, MAX_IMAGE_BYTES, blobToDataUrl, dataUrlToBlob, deleteImages, getImage,
  putImageBlob, releaseUnusedImages, validateImageFile,
} from "@/lib/image-store";

export const BACKUP_FORMAT = "panel-x-pixel-backup";
export const BACKUP_VERSION = 1;
export const MAX_IMPORT_FILE_BYTES = 50 * 1024 * 1024;
export const LARGE_IMPORT_BYTES = 20 * 1024 * 1024;
export const LARGE_EXPORT_BYTES = 15_000_000;

export type BackupAsset = { id: string; type: string; name: string; dataUrl: string };

export type BackupFile = {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  exportedAt: string;
  archive: {
    entries: Entry[];
    activity: ActivityItem[];
    preferences: Preferences;
  };
  assets: BackupAsset[];
};

export type BackupSource = {
  entries: Entry[];
  activity: ActivityItem[];
  compact: boolean;
  reduceMotion: boolean;
};

function newId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** Builds a portable JSON backup. Local images are included as data URLs. */
export async function createBackup(source: BackupSource): Promise<BackupFile> {
  const assets = new Map<string, BackupAsset>();
  const entries = source.entries.map(entry => ({ ...entry }));

  for (const entry of entries) {
    for (const field of ["cover", "panel"] as const) {
      const ref: ArtworkRef | null | undefined = entry[field];
      if (!ref) continue;
      if (ref.kind === "local") {
        let stored;
        try { stored = await getImage(ref.assetId); } catch {
          throw new Error(`The ${field} image for "${entry.title}" could not be read from this browser. Replace or remove it before you export.`);
        }
        if (!stored) {
          throw new Error(`The ${field} image for "${entry.title}" is missing from this browser. Replace or remove it before you export.`);
        }
        if (!assets.has(ref.assetId)) {
          assets.set(ref.assetId, { id: ref.assetId, type: stored.type, name: stored.name, dataUrl: await blobToDataUrl(stored.blob) });
        }
      } else if (ref.url.startsWith("data:")) {
        if (!isLegacyImageDataUrl(ref.url)) throw new Error(`The old ${field} image for "${entry.title}" is not a supported image. Replace or remove it before you export.`);
        const blob = dataUrlToBlob(ref.url);
        if (!blob) throw new Error(`The old ${field} image for "${entry.title}" could not be read. Replace or remove it before you export.`);
        const assetId = newId();
        assets.set(assetId, { id: assetId, type: blob.type, name: `${entry.id}-${field}`, dataUrl: await blobToDataUrl(blob) });
        entry[field] = { kind: "local", assetId };
      }
    }
  }

  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    archive: {
      entries,
      activity: source.activity,
      preferences: { compact: source.compact, reduceMotion: source.reduceMotion },
    },
    assets: Array.from(assets.values()),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/** Checks a parsed backup file before any current data is changed. */
export function validateBackup(input: unknown): ValidationResult<BackupFile> {
  if (!isRecord(input)) return { ok: false, errors: ["This file does not contain a backup."] };
  if (input.format !== BACKUP_FORMAT) return { ok: false, errors: ["This file is not a Panel × Pixel backup."] };
  if (input.version !== BACKUP_VERSION) {
    return { ok: false, errors: [`This backup uses version ${String(input.version ?? "unknown")}. This app reads version ${BACKUP_VERSION}.`] };
  }
  if (typeof input.exportedAt !== "string" || Number.isNaN(new Date(input.exportedAt).getTime())) {
    return { ok: false, errors: ["The backup has no valid export date."] };
  }
  if (!isRecord(input.archive)) return { ok: false, errors: ["The backup has no archive data."] };
  const archive = input.archive;

  const assetIds = new Set<string>();
  const assets: BackupAsset[] = [];
  if (!Array.isArray(input.assets)) return { ok: false, errors: ["The backup image list is missing."] };
  for (let index = 0; index < input.assets.length; index += 1) {
    const raw = input.assets[index];
    if (!isRecord(raw)) return { ok: false, errors: [`Backup image ${index + 1} is damaged.`] };
    const id = typeof raw.id === "string" ? raw.id.trim() : "";
    const type = typeof raw.type === "string" ? raw.type.toLowerCase() : "";
    const name = typeof raw.name === "string" ? raw.name.slice(0, 200) : "image";
    const dataUrl = typeof raw.dataUrl === "string" ? raw.dataUrl : "";
    if (!id || id.length > ENTRY_LIMITS.id) return { ok: false, errors: [`Backup image ${index + 1} has an invalid ID.`] };
    if (assetIds.has(id)) return { ok: false, errors: [`Backup image ${index + 1} has a duplicate ID.`] };
    if (!(ALLOWED_IMAGE_TYPES as readonly string[]).includes(type)) {
      return { ok: false, errors: [`Backup image "${name}" is not a JPEG, PNG, WebP or AVIF image.`] };
    }
    const check = validateImageFile({ type, size: 1, name });
    if (!check.ok) return { ok: false, errors: [`Backup image "${name}": ${check.error}`] };
    const blob = dataUrlToBlob(dataUrl);
    if (!blob || blob.type !== type) {
      return { ok: false, errors: [`Backup image "${name}" is damaged, too large, or not a supported image.`] };
    }
    assetIds.add(id);
    assets.push({ id, type, name, dataUrl });
  }

  if (!Array.isArray(archive.entries)) return { ok: false, errors: ["The backup has no title list."] };
  const entries: Entry[] = [];
  const entryIds = new Set<string>();
  for (let index = 0; index < archive.entries.length; index += 1) {
    const raw = archive.entries[index];
    const label = isRecord(raw) && typeof raw.title === "string" && raw.title.trim() ? `"${raw.title.trim()}"` : `Title ${index + 1}`;
    const result = validateEntryInput(raw);
    if (!result.ok) return { ok: false, errors: [`${label}: ${result.errors[0]}`] };
    if (entryIds.has(result.value.id)) return { ok: false, errors: [`${label} uses a duplicate title ID.`] };
    entryIds.add(result.value.id);
    for (const field of ["cover", "panel"] as const) {
      const ref = result.value[field];
      if (!ref) continue;
      if (ref.kind === "local" && !assetIds.has(ref.assetId)) {
        return { ok: false, errors: [`${label}: the ${field} image is missing from the backup.`] };
      }
      if (ref.kind === "remote" && !/^https?:\/\//i.test(ref.url)) {
        return { ok: false, errors: [`${label}: the ${field} link is not a valid http(s) URL.`] };
      }
    }
    entries.push(result.value);
  }

  if (!isRecord(archive.preferences) || typeof archive.preferences.compact !== "boolean" || typeof archive.preferences.reduceMotion !== "boolean") {
    return { ok: false, errors: ["The backup preferences are damaged."] };
  }
  if (!Array.isArray(archive.activity)) return { ok: false, errors: ["The backup activity journal is damaged."] };
  const activity: ActivityItem[] = [];
  for (let index = 0; index < archive.activity.length; index += 1) {
    const item = normalizeActivityItem(archive.activity[index]);
    if (!item) return { ok: false, errors: [`Backup activity entry ${index + 1} is damaged.`] };
    activity.push(item);
  }

  return {
    ok: true,
    value: {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      exportedAt: input.exportedAt,
      archive: {
        entries,
        activity,
        preferences: { compact: archive.preferences.compact, reduceMotion: archive.preferences.reduceMotion },
      },
      assets,
    },
  };
}

export type BackupCommit = (data: { entries: Entry[]; activity: ActivityItem[]; preferences: Preferences }) => { ok: true } | { ok: false; error: string };
export type BackupApplyResult =
  | { ok: true; entries: Entry[]; activity: ActivityItem[]; preferences: Preferences; imageCount: number }
  | { ok: false; error: string };

/**
 * Imports a backup. New images are staged first; the current archive is only
 * replaced when the commit succeeds. On any failure, staged images are removed.
 */
export async function applyBackup(backup: BackupFile, commit: BackupCommit): Promise<BackupApplyResult> {
  const checked = validateBackup(backup);
  if (!checked.ok) return { ok: false, error: checked.errors[0] };
  const valid = checked.value;
  const staged: string[] = [];
  const idMap = new Map<string, string>();
  let committed = false;
  let entries: Entry[] = [];

  try {
    for (const asset of valid.assets) {
      const blob = dataUrlToBlob(asset.dataUrl);
      if (!blob) throw new Error(`Image "${asset.name}" is not valid or is over the 2 MB limit.`);
      const check = validateImageFile({ type: blob.type, size: blob.size, name: asset.name });
      if (!check.ok) throw new Error(`Image "${asset.name}": ${check.error}`);
      if (blob.size > MAX_IMAGE_BYTES) throw new Error(`Image "${asset.name}" is too large. Use an image under 2 MB.`);
      const stored = await putImageBlob(blob, asset.name);
      staged.push(stored.id);
      idMap.set(asset.id, stored.id);
    }

    entries = valid.archive.entries.map(entry => {
      const next: Entry = { ...entry };
      for (const field of ["cover", "panel"] as const) {
        const ref = next[field];
        if (ref && ref.kind === "local") {
          const mapped = idMap.get(ref.assetId);
          if (!mapped) throw new Error("An image is missing from the backup.");
          next[field] = { kind: "local", assetId: mapped };
        }
      }
      return next;
    });

    for (const entry of entries) {
      const result = validateEntryInput(entry);
      if (!result.ok) throw new Error(`"${entry.title}": ${result.errors[0]}`);
    }

    const result = commit({ entries, activity: valid.archive.activity, preferences: valid.archive.preferences });
    if (!result.ok) throw new Error(result.error);
    committed = true;
  } catch (error) {
    await deleteImages(staged);
    return { ok: false, error: error instanceof Error ? error.message : "Import failed. The current archive was not changed." };
  }

  if (committed) {
    try { await releaseUnusedImages(entries); } catch { /* Cleanup can run again on the next save. */ }
  }
  return { ok: true, entries, activity: valid.archive.activity, preferences: valid.archive.preferences, imageCount: staged.length };
}

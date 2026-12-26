import type { ActivityItem, ActivityUndo, ActivityKind, ArtworkRef, Entry, MediaType, Status } from "@/types/library";
import { activityKindList, isArtwork, isMediaType, isStatus } from "@/types/library";

export const ENTRY_LIMITS = {
  id: 120,
  title: 120,
  format: 80,
  genre: 30,
  genres: 20,
  synopsis: 5000,
  notes: 5000,
  url: 2048,
  total: 100000,
  count: 200,
  yearMin: 1900,
  yearMax: 2200,
} as const;

export type ValidationResult<T> = { ok: true; value: T } | { ok: false; errors: string[] };

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && Number.isInteger(value);
}

export function isHttpUrl(value: string): boolean {
  const text = value.trim();
  if (!text || text.length > ENTRY_LIMITS.url) return false;
  if (text.startsWith("data:")) return false;
  try {
    const url = new URL(text);
    return (url.protocol === "http:" || url.protocol === "https:") && Boolean(url.hostname);
  } catch {
    return false;
  }
}

export function isLegacyImageDataUrl(value: string): boolean {
  return /^data:image\/(?:png|jpe?g|webp|avif);base64,[a-z0-9+/=\s]+$/i.test(value.trim());
}

export function normalizeArtworkRef(value: unknown, allowLegacyDataUrl = false): ArtworkRef | null {
  if (typeof value === "string") {
    const text = value.trim();
    if (!text) return null;
    if (isHttpUrl(text)) return { kind: "remote", url: text };
    if (allowLegacyDataUrl && isLegacyImageDataUrl(text)) return { kind: "remote", url: text };
    return null;
  }
  if (!isRecord(value)) return null;
  if (value.kind === "remote") {
    const url = typeof value.url === "string" ? value.url.trim() : "";
    if (isHttpUrl(url)) return { kind: "remote", url };
    if (allowLegacyDataUrl && isLegacyImageDataUrl(url)) return { kind: "remote", url };
    return null;
  }
  if (value.kind === "local") {
    const assetId = typeof value.assetId === "string" ? value.assetId.trim() : "";
    if (assetId && assetId.length <= ENTRY_LIMITS.id) return { kind: "local", assetId };
  }
  return null;
}

function cleanCount(value: unknown, label: string, errors: string[]): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (!isInteger(value) || value < 0 || value > ENTRY_LIMITS.count) {
    errors.push(`${label} must be a whole number from 0 to ${ENTRY_LIMITS.count}.`);
    return undefined;
  }
  return value;
}

export function validateEntryInput(input: unknown): ValidationResult<Entry> {
  if (!isRecord(input)) return { ok: false, errors: ["Entry data is missing."] };
  const errors: string[] = [];
  const id = typeof input.id === "string" ? input.id.trim() : "";
  if (!id) errors.push("Entry ID is missing.");
  else if (id.length > ENTRY_LIMITS.id) errors.push("Entry ID is too long.");

  const title = typeof input.title === "string" ? input.title.trim() : "";
  if (!title) errors.push("Enter a title.");
  else if (title.length > ENTRY_LIMITS.title) errors.push(`Title must be ${ENTRY_LIMITS.title} characters or fewer.`);

  const type = input.type;
  if (!isMediaType(type)) errors.push("Media type must be anime, manga, manhwa or manhua.");
  const status = input.status;
  if (!isStatus(status)) errors.push("Choose a valid status.");

  const total = input.total;
  if (!isInteger(total) || total < 1 || total > ENTRY_LIMITS.total) {
    errors.push(`Total must be a whole number from 1 to ${ENTRY_LIMITS.total}.`);
  }
  const progress = input.progress;
  if (!isInteger(progress) || progress < 0 || (isInteger(total) && progress > total)) {
    errors.push("Progress must be a whole number within the total.");
  }
  if (isStatus(status) && isInteger(total) && isInteger(progress)) {
    if (status === "planned" && progress !== 0) errors.push("Planned titles must have 0 progress.");
    if (status === "completed" && progress !== total) errors.push("Completed titles must have full progress.");
    if (status === "in_progress" && total > 0 && progress >= total) errors.push("In progress titles must have progress below the total.");
  }

  let score: number | null = null;
  if (input.score !== null && input.score !== undefined) {
    if (!isInteger(input.score) || input.score < 1 || input.score > 10) errors.push("Score must be empty or a whole number from 1 to 10.");
    else score = input.score;
  }

  if (typeof input.favorite !== "boolean") errors.push("Favorite must be true or false.");
  const year = input.year;
  if (!isInteger(year) || year < ENTRY_LIMITS.yearMin || year > ENTRY_LIMITS.yearMax) {
    errors.push(`Release year must be from ${ENTRY_LIMITS.yearMin} to ${ENTRY_LIMITS.yearMax}.`);
  }

  const format = typeof input.format === "string" ? input.format.trim() : "";
  if (format.length > ENTRY_LIMITS.format) errors.push(`Format must be ${ENTRY_LIMITS.format} characters or fewer.`);

  let genres: string[] = [];
  if (!Array.isArray(input.genres) || input.genres.some(item => typeof item !== "string")) {
    errors.push("Genres must be a list of names.");
  } else {
    const cleaned = Array.from(new Set(input.genres.map(item => (item as string).trim()).filter(Boolean)));
    if (cleaned.some(item => item.length > ENTRY_LIMITS.genre)) errors.push(`Each genre must be ${ENTRY_LIMITS.genre} characters or fewer.`);
    if (cleaned.length > ENTRY_LIMITS.genres) errors.push(`Use ${ENTRY_LIMITS.genres} genres or fewer.`);
    genres = cleaned;
  }

  const synopsis = typeof input.synopsis === "string" ? input.synopsis.trim() : "";
  if (synopsis.length > ENTRY_LIMITS.synopsis) errors.push(`Synopsis must be ${ENTRY_LIMITS.synopsis} characters or fewer.`);
  let notes: string | undefined;
  if (input.notes !== undefined && input.notes !== null) {
    if (typeof input.notes !== "string") errors.push("Notes must be text.");
    else if (input.notes.trim().length > ENTRY_LIMITS.notes) errors.push(`Notes must be ${ENTRY_LIMITS.notes} characters or fewer.`);
    else if (input.notes.trim()) notes = input.notes.trim();
  }
  if (!isArtwork(input.art)) errors.push("Choose a valid fallback artwork.");
  const updatedAt = typeof input.updatedAt === "string" && !Number.isNaN(new Date(input.updatedAt).getTime()) ? input.updatedAt : undefined;

  let seasons: number | undefined;
  let volumes: number | undefined;
  if (isMediaType(type)) {
    if (type === "anime") {
      seasons = cleanCount(input.seasons, "Seasons", errors);
      if (input.volumes !== undefined && input.volumes !== null) errors.push("Volumes only apply to manga, manhwa and manhua.");
    } else {
      volumes = cleanCount(input.volumes, "Volumes", errors);
      if (input.seasons !== undefined && input.seasons !== null) errors.push("Seasons only apply to anime.");
    }
  }

  let cover: ArtworkRef | null = null;
  if (input.cover !== undefined && input.cover !== null && input.cover !== "") {
    cover = normalizeArtworkRef(input.cover, false);
    if (!cover) errors.push("Cover must be an http(s) image link or an uploaded image.");
  }
  let panel: ArtworkRef | null = null;
  if (input.panel !== undefined && input.panel !== null && input.panel !== "") {
    panel = normalizeArtworkRef(input.panel, false);
    if (!panel) errors.push("Panel must be an http(s) image link or an uploaded image.");
  }

  if (errors.length || !isMediaType(type) || !isStatus(status) || !isArtwork(input.art) || !isInteger(total) || !isInteger(progress) || !isInteger(year)) {
    return { ok: false, errors: errors.length ? errors : ["Entry data is invalid."] };
  }

  return {
    ok: true,
    value: {
      id,
      title,
      type,
      status,
      progress,
      total,
      ...(seasons !== undefined ? { seasons } : {}),
      ...(volumes !== undefined ? { volumes } : {}),
      cover,
      panel,
      score,
      favorite: input.favorite as boolean,
      year,
      format,
      genres,
      synopsis,
      ...(notes ? { notes } : {}),
      ...(updatedAt ? { updatedAt } : {}),
      art: input.art,
    },
  };
}

function clampInteger(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(value)));
}

function defaultFormat(type: MediaType): string {
  return type === "anime" ? "TV series" : type === "manhwa" ? "Webtoon" : type === "manhua" ? "Full-color comic" : "Manga";
}

/** Lenient reader for stored data. It applies the v2 to v3 field migration and status invariants. */
export function normalizeEntry(input: unknown, fallbackYear = 2025): Entry | null {
  if (!isRecord(input)) return null;
  const id = typeof input.id === "string" ? input.id.trim() : "";
  const title = typeof input.title === "string" ? input.title.trim().slice(0, ENTRY_LIMITS.title) : "";
  if (!id || id.length > ENTRY_LIMITS.id || !title || !isMediaType(input.type)) return null;
  const type = input.type;

  const total = clampInteger(input.total, 1, ENTRY_LIMITS.total, 1);
  let progress = clampInteger(input.progress, 0, total, 0);
  let status: Status = isStatus(input.status) ? input.status : "planned";
  if (status === "completed") progress = total;
  else if (status === "planned") progress = 0;
  else if (status === "in_progress" && progress >= total) { status = "completed"; progress = total; }

  const rawSeasons = input.seasons;
  const rawVolumes = input.volumes;
  let seasons: number | undefined;
  let volumes: number | undefined;
  if (type === "anime") {
    if (rawSeasons !== undefined && rawSeasons !== null && rawSeasons !== "") seasons = clampInteger(rawSeasons, 0, ENTRY_LIMITS.count, 0);
  } else {
    const rawCount = rawVolumes !== undefined && rawVolumes !== null && rawVolumes !== "" ? rawVolumes : rawSeasons;
    if (rawCount !== undefined && rawCount !== null && rawCount !== "") volumes = clampInteger(rawCount, 0, ENTRY_LIMITS.count, 0);
  }

  const format = typeof input.format === "string" ? input.format.trim().slice(0, ENTRY_LIMITS.format) : "";
  const genres = Array.isArray(input.genres)
    ? Array.from(new Set(input.genres.filter((item): item is string => typeof item === "string").map(item => item.trim().slice(0, ENTRY_LIMITS.genre)).filter(Boolean))).slice(0, ENTRY_LIMITS.genres)
    : [];
  const synopsis = typeof input.synopsis === "string" ? input.synopsis.trim().slice(0, ENTRY_LIMITS.synopsis) : "";
  const rawNotes = typeof input.notes === "string" ? input.notes.trim().slice(0, ENTRY_LIMITS.notes) : "";
  const updatedAt = typeof input.updatedAt === "string" && !Number.isNaN(new Date(input.updatedAt).getTime()) ? input.updatedAt : undefined;
  const score = isInteger(input.score) && input.score >= 1 && input.score <= 10 ? input.score : null;
  const year = clampInteger(input.year, ENTRY_LIMITS.yearMin, ENTRY_LIMITS.yearMax, fallbackYear);
  const hasCover = Object.prototype.hasOwnProperty.call(input, "cover") && input.cover !== undefined;
  const hasPanel = Object.prototype.hasOwnProperty.call(input, "panel") && input.panel !== undefined;
  const cover = normalizeArtworkRef(input.cover, true);
  const panel = normalizeArtworkRef(input.panel, true);

  return {
    id, title, type, status, progress, total,
    ...(seasons !== undefined ? { seasons } : {}),
    ...(volumes !== undefined ? { volumes } : {}),
    ...(hasCover ? { cover } : {}),
    ...(hasPanel ? { panel } : {}),
    score,
    favorite: Boolean(input.favorite),
    year,
    format: format || defaultFormat(type),
    genres,
    synopsis,
    ...(rawNotes ? { notes: rawNotes } : {}),
    ...(updatedAt ? { updatedAt } : {}),
    art: isArtwork(input.art) ? input.art : "forest",
  };
}

export function legacyImageRefs(entries: Entry[]): { entryId: string; field: "cover" | "panel"; dataUrl: string }[] {
  const found: { entryId: string; field: "cover" | "panel"; dataUrl: string }[] = [];
  for (const entry of entries) {
    for (const field of ["cover", "panel"] as const) {
      const ref = entry[field];
      if (ref && ref.kind === "remote" && ref.url.startsWith("data:")) {
        found.push({ entryId: entry.id, field, dataUrl: ref.url });
      }
    }
  }
  return found;
}

function cleanUndo(value: unknown): ActivityUndo | undefined {
  if (!isRecord(value)) return undefined;
  if (!isInteger(value.progress) || value.progress < 0 || !isStatus(value.status)) return undefined;
  return { progress: value.progress, status: value.status };
}

export function normalizeActivityItem(input: unknown): ActivityItem | null {
  if (!isRecord(input)) return null;
  const id = typeof input.id === "string" && input.id.trim() ? input.id.trim().slice(0, ENTRY_LIMITS.id) : "";
  const entryId = typeof input.entryId === "string" && input.entryId.trim() ? input.entryId.trim().slice(0, ENTRY_LIMITS.id) : "";
  const title = typeof input.title === "string" ? input.title.trim().slice(0, ENTRY_LIMITS.title) : "";
  const type = isMediaType(input.type) ? input.type : null;
  const kind: ActivityKind | null = typeof input.kind === "string" && (activityKindList as string[]).includes(input.kind) ? input.kind as ActivityKind : null;
  const detail = typeof input.detail === "string" ? input.detail.slice(0, 500) : "";
  const at = typeof input.at === "string" && !Number.isNaN(new Date(input.at).getTime()) ? input.at : "";
  if (!id || !entryId || !title || !type || !kind || !at) return null;
  const undo = cleanUndo(input.undo);
  return { id, entryId, title, type, kind, detail, at, ...(undo ? { undo } : {}) };
}

export function normalizeActivity(items: unknown): ActivityItem[] {
  if (!Array.isArray(items)) return [];
  return items.map(normalizeActivityItem).filter((item): item is ActivityItem => Boolean(item));
}

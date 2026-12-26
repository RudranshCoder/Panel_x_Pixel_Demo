import { catalogEntries, discoverEntries } from "@/data/catalog";
import { genreOptions } from "@/data/genres";
import type { MediaType, Status } from "@/types/library";
import { isMediaType } from "@/types/library";

export type Reference = {
  title?: string;
  type?: MediaType;
  format?: string;
  countryOfOrigin?: string;
  total?: number;
  seasons?: number;
  volumes?: number;
  status?: Status;
  genres?: string[];
  cover?: string | null;
  synopsis?: string;
  year?: number;
};

export const REFERENCE_TITLE_MAX = 120;

export function parseLookupRequest(params: { get(name: string): string | null }): { ok: true; title: string; type: MediaType } | { ok: false; error: string; status: number } {
  const rawTitle = params.get("title") ?? "";
  const title = rawTitle.trim().replace(/\s+/g, " ");
  if (!title) return { ok: false, error: "Enter a title to look up.", status: 400 };
  if (title.length > REFERENCE_TITLE_MAX) return { ok: false, error: `Title is too long. Use ${REFERENCE_TITLE_MAX} characters or fewer.`, status: 400 };
  const rawType = params.get("type");
  if (!isMediaType(rawType)) return { ok: false, error: "Media type must be anime, manga, manhwa or manhua.", status: 400 };
  return { ok: true, title, type: rawType };
}

const statusMap: Record<string, Status> = {
  FINISHED: "completed",
  RELEASING: "in_progress",
  NOT_YET_RELEASED: "planned",
  CANCELLED: "dropped",
  HIATUS: "on_hold",
};

const genreMap: Record<string, string> = {
  "Sci-Fi": "Science fiction",
  "Slice of Life": "Slice of life",
  "Mahou Shoujo": "Fantasy",
};

function normalizeGenre(genre: string) {
  if (genreMap[genre]) return genreMap[genre];
  const match = genreOptions.find(option => option.toLowerCase() === genre.toLowerCase());
  return match ?? genre;
}

function cleanSynopsis(value: unknown) {
  if (typeof value !== "string") return undefined;
  const text = value.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
  return text || undefined;
}

function positiveInteger(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && Number.isInteger(value) && value > 0 ? value : undefined;
}

function normalizeTitle(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function primaryTitle(value: string): string {
  return normalizeTitle(value).split(":")[0].trim();
}

/**
 * Looks up a title in the bundled catalog. It filters by media type first and
 * never returns an entry of a different type.
 */
export function localReference(title: string, type: MediaType, entries?: typeof catalogEntries): Reference | null {
  if (!isMediaType(type)) return null;
  const needle = normalizeTitle(title);
  if (!needle) return null;
  const base = primaryTitle(title);
  const pool = (entries ?? [...catalogEntries, ...discoverEntries]).filter(entry => entry.type === type);
  const normalized = (entry: { title: string }) => normalizeTitle(entry.title);
  const match = pool.find(entry => normalized(entry) === needle)
    ?? (base ? pool.find(entry => primaryTitle(entry.title) === base) : undefined)
    ?? pool.find(entry => normalized(entry).startsWith(needle))
    ?? pool.find(entry => normalized(entry).includes(needle))
    ?? (base && base !== needle ? pool.find(entry => normalized(entry).includes(base)) : undefined);
  if (!match) return null;
  const cover = match.cover && match.cover.kind === "remote" ? match.cover.url : null;
  return {
    title: match.title,
    type: match.type,
    format: match.format,
    total: match.total,
    ...(match.type === "anime"
      ? (typeof match.seasons === "number" ? { seasons: match.seasons } : {})
      : (typeof match.volumes === "number" ? { volumes: match.volumes } : {})),
    status: match.status,
    genres: match.genres,
    cover,
    synopsis: match.synopsis,
    year: match.year,
  };
}

const formatLabels: Record<string, string> = {
  TV: "TV series",
  TV_SHORT: "TV short",
  MOVIE: "Film",
  SPECIAL: "Special",
  OVA: "OVA",
  ONA: "ONA",
  MUSIC: "Music",
  MANGA: "Manga",
  NOVEL: "Novel",
  ONE_SHOT: "One-shot",
};

/** Converts an AniList Media object to the reference payload without guessing counts. */
export function mapAniListMedia(media: Record<string, unknown>, type: MediaType, fallbackTitle: string): Reference {
  const mediaTitles = media.title as { english?: string | null; romaji?: string | null } | undefined;
  const format = typeof media.format === "string" ? media.format : "";
  const total = type === "anime" ? positiveInteger(media.episodes) : positiveInteger(media.chapters);
  const volumes = type === "anime" ? undefined : positiveInteger(media.volumes);
  const seasons = type === "anime" ? (format === "TV" || format === "TV_SHORT" ? 1 : undefined) : undefined;
  const genres = Array.isArray(media.genres)
    ? Array.from(new Set((media.genres as unknown[]).filter((item): item is string => typeof item === "string").map(normalizeGenre)))
    : undefined;
  const startDate = media.startDate as { year?: number | null } | undefined;
  const coverImage = media.coverImage as { extraLarge?: string | null; large?: string | null } | undefined;
  const cover = typeof coverImage?.extraLarge === "string" && coverImage.extraLarge ? coverImage.extraLarge
    : typeof coverImage?.large === "string" && coverImage.large ? coverImage.large : null;
  const year = positiveInteger(startDate?.year);
  const country = typeof media.countryOfOrigin === "string" && media.countryOfOrigin.trim() ? media.countryOfOrigin.trim() : undefined;
  const title = (mediaTitles?.english || mediaTitles?.romaji || fallbackTitle || "").trim();
  return {
    ...(title ? { title } : {}),
    type,
    ...(format && formatLabels[format] ? { format: formatLabels[format] } : {}),
    ...(country ? { countryOfOrigin: country } : {}),
    ...(total !== undefined ? { total } : {}),
    ...(seasons !== undefined ? { seasons } : {}),
    ...(volumes !== undefined ? { volumes } : {}),
    ...(typeof media.status === "string" && statusMap[media.status] ? { status: statusMap[media.status] } : {}),
    ...(genres?.length ? { genres } : {}),
    ...(cover ? { cover } : {}),
    ...(cleanSynopsis(media.description) ? { synopsis: cleanSynopsis(media.description) } : {}),
    ...(year !== undefined ? { year } : {}),
  };
}

const anilistQuery = `
query ($search: String, $type: MediaType) {
  Media(search: $search, type: $type, sort: SEARCH_MATCH) {
    title { english romaji }
    format
    countryOfOrigin
    status
    episodes
    chapters
    volumes
    genres
    description(asHtml: false)
    startDate { year }
    coverImage { extraLarge large }
  }
}`;

export const ANILIST_TIMEOUT_MS = 4000;
export const ANILIST_MAX_ATTEMPTS = 2;
export const ANILIST_RETRY_DELAY_MS = 200;
export const ANILIST_CACHE_TTL_MS = 5 * 60 * 1000;
export const ANILIST_CACHE_MAX_ENTRIES = 50;
const ANILIST_ENDPOINT = "https://graphql.anilist.co";

export type AniListErrorReason = "timeout" | "rate_limited" | "unavailable";
export type AniListLookupResult =
  | { status: "ok"; reference: Reference; cached: boolean }
  | { status: "not_found" }
  | { status: "error"; reason: AniListErrorReason; message: string };

export const anilistErrorMessages: Record<AniListErrorReason, string> = {
  timeout: "AniList did not respond in time. Try again, or fill the fields by hand.",
  rate_limited: "AniList is receiving too many requests right now. Wait a moment and try again, or fill the fields by hand.",
  unavailable: "AniList is unavailable right now. Try again, or fill the fields by hand.",
};

export type AniListFetchOptions = {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  maxAttempts?: number;
  retryDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
};

type CacheEntry = { reference: Reference; expiresAt: number };
const anilistCache = new Map<string, CacheEntry>();

export function clearAniListCache() {
  anilistCache.clear();
}

function cacheKey(title: string, type: MediaType) {
  return `${type}:${normalizeTitle(title)}`;
}

function copyReference(reference: Reference): Reference {
  return { ...reference, ...(reference.genres ? { genres: [...reference.genres] } : {}) };
}

function readCached(key: string): Reference | null {
  const entry = anilistCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    anilistCache.delete(key);
    return null;
  }
  anilistCache.delete(key);
  anilistCache.set(key, entry);
  return copyReference(entry.reference);
}

function writeCached(key: string, reference: Reference) {
  if (anilistCache.size >= ANILIST_CACHE_MAX_ENTRIES && !anilistCache.has(key)) {
    const oldest = anilistCache.keys().next().value;
    if (oldest !== undefined) anilistCache.delete(oldest);
  }
  anilistCache.delete(key);
  anilistCache.set(key, { reference: copyReference(reference), expiresAt: Date.now() + ANILIST_CACHE_TTL_MS });
}

const TIMEOUT_SENTINEL = Symbol("anilist-timeout");
type AttemptOutcome =
  | { status: "ok"; reference: Reference }
  | { status: "not_found" }
  | { status: "error"; reason: "rate_limited" }
  | { status: "retry"; reason: "timeout" | "unavailable" };

function isAbortError(error: unknown) {
  return typeof error === "object" && error !== null && "name" in error && ["AbortError", "TimeoutError"].includes(String((error as { name: unknown }).name));
}

async function attemptAniList(title: string, type: MediaType, fetchImpl: typeof fetch, timeoutMs: number): Promise<AttemptOutcome> {
  const controller = new AbortController();
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
      reject(TIMEOUT_SENTINEL);
    }, timeoutMs);
  });
  try {
    const response = await Promise.race([
      fetchImpl(ANILIST_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          query: anilistQuery,
          variables: { search: title, type: type === "anime" ? "ANIME" : "MANGA" },
        }),
        signal: controller.signal,
        cache: "no-store",
      }),
      timeout,
    ]);
    if (response.status === 404) return { status: "not_found" };
    if (response.status === 429) return { status: "error", reason: "rate_limited" };
    if (!response.ok) return { status: "retry", reason: "unavailable" };
    let payload: { data?: { Media?: Record<string, unknown> | null } };
    try {
      payload = await Promise.race([response.json(), timeout]) as typeof payload;
    } catch (error) {
      if (timedOut || error === TIMEOUT_SENTINEL || isAbortError(error)) return { status: "retry", reason: "timeout" };
      return { status: "retry", reason: "unavailable" };
    }
    const media = payload?.data?.Media;
    if (!media || typeof media !== "object") return { status: "not_found" };
    return { status: "ok", reference: mapAniListMedia(media, type, title) };
  } catch (error) {
    if (timedOut || error === TIMEOUT_SENTINEL || isAbortError(error)) return { status: "retry", reason: "timeout" };
    return { status: "retry", reason: "unavailable" };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/** Asks AniList for a title with a timeout, one retry, and a small in-memory cache. */
export async function fetchAniListReference(title: string, type: MediaType, options: AniListFetchOptions = {}): Promise<AniListLookupResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = Math.max(1, options.timeoutMs ?? ANILIST_TIMEOUT_MS);
  const maxAttempts = Math.max(1, Math.floor(options.maxAttempts ?? ANILIST_MAX_ATTEMPTS));
  const retryDelayMs = Math.max(0, options.retryDelayMs ?? ANILIST_RETRY_DELAY_MS);
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms)));
  const key = cacheKey(title, type);
  const cached = readCached(key);
  if (cached) return { status: "ok", reference: cached, cached: true };
  let lastRetry: "timeout" | "unavailable" = "unavailable";
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    if (attempt > 0 && retryDelayMs > 0) await sleep(retryDelayMs);
    const outcome = await attemptAniList(title, type, fetchImpl, timeoutMs);
    if (outcome.status === "ok") {
      writeCached(key, outcome.reference);
      return { status: "ok", reference: copyReference(outcome.reference), cached: false };
    }
    if (outcome.status === "not_found") return { status: "not_found" };
    if (outcome.status === "error") {
      return { status: "error", reason: outcome.reason, message: anilistErrorMessages[outcome.reason] };
    }
    lastRetry = outcome.reason;
  }
  return { status: "error", reason: lastRetry, message: anilistErrorMessages[lastRetry] };
}

/** Client-side check for a reference payload returned by the lookup route. */
export function isValidReferencePayload(value: unknown): value is Reference {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const ref = value as Record<string, unknown>;
  if (ref.title !== undefined && typeof ref.title !== "string") return false;
  if (ref.total !== undefined && (typeof ref.total !== "number" || !Number.isFinite(ref.total) || ref.total < 1)) return false;
  if (ref.seasons !== undefined && (typeof ref.seasons !== "number" || !Number.isFinite(ref.seasons) || ref.seasons < 0)) return false;
  if (ref.volumes !== undefined && (typeof ref.volumes !== "number" || !Number.isFinite(ref.volumes) || ref.volumes < 0)) return false;
  if (ref.year !== undefined && (typeof ref.year !== "number" || !Number.isFinite(ref.year))) return false;
  if (ref.cover !== undefined && ref.cover !== null && typeof ref.cover !== "string") return false;
  if (ref.genres !== undefined && (!Array.isArray(ref.genres) || ref.genres.some(item => typeof item !== "string"))) return false;
  if (ref.synopsis !== undefined && typeof ref.synopsis !== "string") return false;
  return true;
}

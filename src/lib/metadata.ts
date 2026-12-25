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
  const coverImage = media.coverImage as { large?: string | null } | undefined;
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
    ...(coverImage?.large && typeof coverImage.large === "string" ? { cover: coverImage.large } : {}),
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
    coverImage { large }
  }
}`;

/** Asks AniList for a title. Returns null when the service is unavailable or has no match. */
export async function fetchAniListReference(title: string, type: MediaType, fetchImpl: typeof fetch = fetch): Promise<Reference | null> {
  try {
    const response = await fetchImpl("https://graphql.anilist.co", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        query: anilistQuery,
        variables: { search: title, type: type === "anime" ? "ANIME" : "MANGA" },
      }),
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
    if (!response.ok) return null;
    const payload = await response.json() as { data?: { Media?: Record<string, unknown> | null } };
    const media = payload?.data?.Media;
    if (!media || typeof media !== "object") return null;
    return mapAniListMedia(media, type, title);
  } catch {
    return null;
  }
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

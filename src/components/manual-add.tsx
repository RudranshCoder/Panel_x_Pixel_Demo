"use client";
import { useState } from "react";
import Image from "next/image";
import { Wand2 } from "lucide-react";
import type { Artwork, ArtworkRef, Entry, MediaType } from "@/types/library";
import { countLabel, totalLabel, unitSingular } from "@/types/library";
import { coverChoiceSrc, coverChoices } from "@/data/covers";
import { genreOptions } from "@/data/genres";
import { newActivity, pushActivity, updateDemo, useDemoStore } from "@/lib/demo-store";
import { Button, Dialog } from "./ui";
import { useArtworkUrl } from "./artwork";
import { putImageFile } from "@/lib/image-store";
import { isHttpUrl, validateEntryInput } from "@/lib/validation";
import { isValidReferencePayload, type Reference } from "@/lib/metadata";

type Notice = { kind: "info" | "error"; text: string };
type LookupPayload = { ok?: boolean; source?: string; reason?: string; reference?: unknown; error?: string };

function defaultFormat(type: MediaType) {
  return type === "anime" ? "TV series" : type === "manhwa" ? "Webtoon" : type === "manhua" ? "Full-color comic" : "Manga";
}

function newId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function ManualAddDialog({ onOpenChange, onAdded, initialType = "anime" }: { onOpenChange: (open: boolean) => void; onAdded: (title: string, saved: boolean, error?: string) => void; initialType?: MediaType }) {
  const { entries } = useDemoStore();
  const [type, setType] = useState<MediaType>(initialType);
  const [title, setTitle] = useState("");
  const [total, setTotal] = useState("12");
  const [seasons, setSeasons] = useState("");
  const [volumes, setVolumes] = useState("");
  const [year, setYear] = useState("2025");
  const [genres, setGenres] = useState<string[]>([]);
  const [synopsis, setSynopsis] = useState("");
  const [cover, setCover] = useState<ArtworkRef | null>(null);
  const [coverUrl, setCoverUrl] = useState("");
  const [art, setArt] = useState<Artwork>("forest");
  const [lookupTitle, setLookupTitle] = useState("");
  const [fetching, setFetching] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [failedPreview, setFailedPreview] = useState<string | null>(null);

  const coverPreview = useArtworkUrl(cover);
  const allGenres = Array.from(new Set([...genreOptions, ...genres]));
  const isAnime = type === "anime";
  const countValue = isAnime ? seasons : volumes;
  const setCountValue = isAnime ? setSeasons : setVolumes;

  function toggleGenre(genre: string) {
    setGenres(current => current.includes(genre) ? current.filter(item => item !== genre) : [...current, genre]);
  }

  async function fetchReference() {
    const query = lookupTitle.trim() || title.trim();
    if (!query) { setNotice({ kind: "error", text: "Enter a title to look up." }); return; }
    setFetching(true);
    setNotice(null);
    try {
      const response = await fetch(`/api/reference?title=${encodeURIComponent(query)}&type=${type}`);
      let payload: LookupPayload | null = null;
      try { payload = await response.json() as LookupPayload; } catch { payload = null; }
      if (!response.ok || !payload || payload.ok !== true || !isValidReferencePayload(payload.reference)) {
        if (payload?.error) setNotice({ kind: "error", text: payload.error });
        else if (response.status === 404) setNotice({ kind: "error", text: "No matching title found. Check the spelling or fill the fields by hand." });
        else if (response.ok) setNotice({ kind: "error", text: "The lookup returned data we could not use. Fill the fields by hand." });
        else setNotice({ kind: "error", text: "Could not reach the lookup service. Try again, or fill the fields by hand." });
        return;
      }
      const ref: Reference = payload.reference;
      if (ref.title) { setTitle(ref.title); setLookupTitle(ref.title); }
      if (typeof ref.total === "number" && ref.total > 0) setTotal(String(ref.total));
      if (isAnime) {
        if (typeof ref.seasons === "number") setSeasons(String(ref.seasons));
      } else if (typeof ref.volumes === "number") {
        setVolumes(String(ref.volumes));
      }
      if (ref.genres?.length) setGenres(Array.from(new Set(ref.genres)));
      if (ref.cover && isHttpUrl(ref.cover)) { setCover({ kind: "remote", url: ref.cover }); setCoverUrl(ref.cover); }
      if (ref.synopsis) setSynopsis(ref.synopsis);
      if (typeof ref.year === "number" && Number.isInteger(ref.year) && ref.year >= 1900 && ref.year <= 2200) setYear(String(ref.year));
      const hint = " Check the fields and edit them before you add the title.";
      const fallback = payload.reason === "timeout"
        ? "AniList timed out."
        : payload.reason === "rate_limited" ? "AniList is busy right now." : "AniList did not respond.";
      setNotice({
        kind: "info",
        text: payload.source === "anilist" ? `Filled from AniList.${hint}` : `${fallback} Filled from the local catalog.${hint}`,
      });
    } catch {
      setNotice({ kind: "error", text: "Could not reach the lookup service. Try again, or fill the fields by hand." });
    } finally {
      setFetching(false);
    }
  }

  function onUrlChange(value: string) {
    setCoverUrl(value);
    setCover(value.trim() && isHttpUrl(value) ? { kind: "remote", url: value.trim() } : null);
  }

  async function onImageFile(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    setNotice(null);
    try {
      const stored = await putImageFile(file);
      setCover({ kind: "local", assetId: stored.id });
      setCoverUrl("");
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? error.message : "Could not store the image in this browser." });
    } finally {
      setUploading(false);
    }
  }

  async function lookupCover(query: string, lookupType: MediaType): Promise<string | null> {
    try {
      const response = await fetch(`/api/reference?title=${encodeURIComponent(query)}&type=${lookupType}`);
      if (!response.ok) return null;
      const payload = await response.json() as LookupPayload;
      if (payload?.ok !== true || !isValidReferencePayload(payload.reference)) return null;
      return payload.reference.cover && isHttpUrl(payload.reference.cover) ? payload.reference.cover : null;
    } catch {
      return null;
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextTitle = title.trim();
    if (coverUrl.trim() && !isHttpUrl(coverUrl)) { setNotice({ kind: "error", text: "Cover must be an http(s) image link or an uploaded image." }); return; }
    if (entries.some(entry => entry.type === type && entry.title.trim().toLowerCase() === nextTitle.toLowerCase())) {
      setNotice({ kind: "error", text: `"${nextTitle || "This title"}" is already in your ${type} library.` });
      return;
    }
    setSaving(true);
    let finalCover = cover;
    if (nextTitle && !finalCover && !coverUrl.trim()) {
      const found = await lookupCover(nextTitle, type);
      if (found) {
        finalCover = { kind: "remote", url: found };
        setCover(finalCover);
        setCoverUrl(found);
      }
    }
    setSaving(false);
    const countText = countValue.trim();
    const raw = {
      id: newId(),
      title: nextTitle,
      type,
      status: "planned",
      progress: 0,
      total: Number(total),
      ...(isAnime ? { seasons: countText === "" ? undefined : Number(countText) } : { volumes: countText === "" ? undefined : Number(countText) }),
      cover: finalCover ?? null,
      panel: null,
      score: null,
      favorite: false,
      year: Number(year),
      format: defaultFormat(type),
      genres,
      synopsis: synopsis.trim(),
      updatedAt: new Date().toISOString(),
      art,
    };
    const validated = validateEntryInput(raw);
    if (!validated.ok) { setNotice({ kind: "error", text: validated.errors.join(" ") }); return; }
    const entry: Entry = validated.value;
    const result = updateDemo(state => pushActivity({ ...state, entries: [entry, ...state.entries] }, newActivity(entry, "added", "Added to library")));
    onAdded(entry.title, result.ok, result.ok ? undefined : result.error);
    onOpenChange(false);
  }

  const completedUnit = unitSingular(type);
  const previewBroken = Boolean(coverPreview.src && failedPreview === coverPreview.src);
  const previewSrc = coverPreview.src && !previewBroken ? coverPreview.src : coverChoiceSrc(art);

  return <Dialog open onOpenChange={onOpenChange} title="Add a title">
    <form onSubmit={handleSubmit} noValidate>
      <div className="reference-row">
        <label className="search-input"><Wand2 size={16}/><input value={lookupTitle} onChange={event => setLookupTitle(event.target.value)} placeholder="Look up a title on AniList" aria-label="Reference title"/></label>
        <Button type="button" onClick={fetchReference} disabled={fetching}>{fetching ? "Looking up…" : "Fetch reference"}</Button>
      </div>
      <p className="reference-note">Title lookup asks AniList. If it is unreachable, it uses the local catalog for the same media type.</p>
      {notice && <p className={`form-message is-${notice.kind}`} role={notice.kind === "error" ? "alert" : "status"}>{notice.text}</p>}

      <label className="field-label">Title<input name="title" value={title} onChange={event => setTitle(event.target.value)} required maxLength={120} autoFocus/></label>
      <label className="field-label">Media type<select name="type" value={type} onChange={event => setType(event.target.value as MediaType)}><option value="anime">Anime</option><option value="manga">Manga</option><option value="manhwa">Manhwa</option><option value="manhua">Manhua</option></select></label>
      <label className="field-label">{totalLabel(type)}<input name="total" type="number" min={1} max={100000} step={1} value={total} onChange={event => setTotal(event.target.value)} required/></label>
      <label className="field-label">{countLabel(type)}<input name={isAnime ? "seasons" : "volumes"} type="number" min={0} max={200} step={1} value={countValue} onChange={event => setCountValue(event.target.value)} placeholder="0"/></label>
      <label className="field-label">Release year<input name="year" type="number" min={1900} max={2200} step={1} value={year} onChange={event => setYear(event.target.value)} required/></label>

      <div className="field-label">Cover
        <div className="photo-row">
          <div className="photo-preview"><Image src={previewSrc} alt="Cover preview" width={156} height={234} unoptimized onError={() => { if (coverPreview.src) setFailedPreview(coverPreview.src); }}/></div>
          <div className="photo-fields">
            <input
              value={cover?.kind === "local" ? "Uploaded image (stored in this browser)" : coverUrl}
              readOnly={cover?.kind === "local"}
              onChange={event => onUrlChange(event.target.value)}
              placeholder="Image URL (https://…)"
              aria-label="Cover image URL"
            />
            <div className="photo-actions">
              <label className="button photo-upload">Upload cover<input type="file" accept="image/jpeg,image/png,image/webp,image/avif" disabled={uploading} onChange={event => { const file = event.target.files?.[0]; event.currentTarget.value = ""; void onImageFile(file); }}/></label>
              {(cover || coverUrl) && <Button type="button" onClick={() => { setCover(null); setCoverUrl(""); }}>Remove cover</Button>}
            </div>
            <p className="field-hint">JPEG, PNG, WebP or AVIF. Maximum 25 MB. Images over 2000 px are scaled down before saving. Uploaded images stay in this browser. {uploading ? "Storing image…" : ""}</p>
          </div>
        </div>
        <span className="cover-choices-label">Or pick a cover style</span>
        <div className="cover-choices" role="group" aria-label="Cover style choices">
          {coverChoices.map(choice => {
            const selected = !cover && !coverUrl.trim() && art === choice.id;
            return <button type="button" key={choice.id} className={`cover-choice${selected ? " is-selected" : ""}`} aria-pressed={selected} onClick={() => { setCover(null); setCoverUrl(""); setArt(choice.id); setNotice(null); }}>
              <Image src={choice.src} alt="" width={54} height={81} unoptimized/>
              <span>{choice.label}</span>
            </button>;
          })}
        </div>
        <p className="field-hint">When you add the title, the app asks AniList for its cover. If none is found, the selected cover style is used.</p>
      </div>

      <div className="field-label">Genres
        <div className="genre-picker" role="group" aria-label="Genres">
          {allGenres.map(genre => {
            const selected = genres.includes(genre);
            return <button type="button" key={genre} className={`chip ${selected ? "is-selected" : ""}`} aria-pressed={selected} onClick={() => toggleGenre(genre)}>{genre}</button>;
          })}
        </div>
      </div>

      <label className="field-label">Synopsis<textarea value={synopsis} onChange={event => setSynopsis(event.target.value)} rows={3} maxLength={5000}/></label>
      <p className="reference-note">Starts as Planned with 0 {completedUnit === "episode" ? "episodes" : "chapters"} completed</p>
      <Button variant="primary" type="submit" className="sheet-submit" disabled={uploading || saving}>{saving ? "Adding…" : "Add title"}</Button>
    </form>
  </Dialog>;
}

"use client";
import { useState } from "react";
import Image from "next/image";
import { ImagePlus, Trash2, Wand2 } from "lucide-react";
import type { ArtworkRef, Entry, Status } from "@/types/library";
import { countLabel, progressLabel, statusLabels, statusList, totalLabel } from "@/types/library";
import { genreOptions } from "@/data/genres";
import { changeEntry } from "./media";
import { Button, Dialog } from "./ui";
import { useArtworkUrl } from "./artwork";
import { putImageFile, validateImageFile } from "@/lib/image-store";
import { isHttpUrl, validateEntryInput } from "@/lib/validation";
import { planTransition } from "@/lib/status-rules";
import { isValidReferencePayload, type Reference } from "@/lib/metadata";

type Notice = { kind: "info" | "error"; text: string };
type LookupPayload = { ok?: boolean; source?: string; reference?: unknown; error?: string };

function sourceMessage(source: string, editHint = false): string {
  const hint = editHint ? " Check the fields and edit them before you save." : "";
  if (source === "anilist") return `Filled from AniList.${hint}`;
  return `AniList did not respond. Filled from the local catalog.${hint}`;
}

function formatDefault(type: Entry["type"]) {
  return type === "anime" ? "TV series" : type === "manhwa" ? "Webtoon" : type === "manhua" ? "Full-color comic" : "Manga";
}

export function EntryEditor({ entry, onDelete }: { entry: Entry; onDelete: () => void }) {
  const [title, setTitle] = useState(entry.title);
  const [status, setStatus] = useState<Status>(entry.status);
  const [total, setTotal] = useState(String(entry.total));
  const [seasons, setSeasons] = useState(entry.seasons !== undefined ? String(entry.seasons) : "");
  const [volumes, setVolumes] = useState(entry.volumes !== undefined ? String(entry.volumes) : "");
  const [progress, setProgress] = useState(String(entry.progress));
  const [year, setYear] = useState(String(entry.year));
  const [score, setScore] = useState(entry.score !== null ? String(entry.score) : "");
  const [cover, setCover] = useState<ArtworkRef | null>(entry.cover ?? null);
  const [coverUrl, setCoverUrl] = useState(entry.cover?.kind === "remote" ? entry.cover.url : "");
  const [panel, setPanel] = useState<ArtworkRef | null>(entry.panel ?? null);
  const [panelUrl, setPanelUrl] = useState(entry.panel?.kind === "remote" ? entry.panel.url : "");
  const [synopsis, setSynopsis] = useState(entry.synopsis);
  const [notes, setNotes] = useState(entry.notes ?? "");
  const [genres, setGenres] = useState<string[]>(entry.genres);
  const [lookupTitle, setLookupTitle] = useState(entry.title);
  const [fetching, setFetching] = useState(false);
  const [uploading, setUploading] = useState<"cover" | "panel" | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [saved, setSaved] = useState(false);
  const [failedPreview, setFailedPreview] = useState<string | null>(null);
  const [failedPanelPreview, setFailedPanelPreview] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<{ message: string; commit: () => void } | null>(null);

  const coverPreview = useArtworkUrl(cover);
  const panelPreview = useArtworkUrl(panel);
  const allGenres = Array.from(new Set([...genreOptions, ...genres]));
  const isAnime = entry.type === "anime";
  const countValue = isAnime ? seasons : volumes;
  const setCountValue = isAnime ? setSeasons : setVolumes;

  function clearFeedback() { setNotice(null); setSaved(false); }

  function toggleGenre(genre: string) {
    setGenres(current => current.includes(genre) ? current.filter(item => item !== genre) : [...current, genre]);
    clearFeedback();
  }

  function onTotalChange(value: string) {
    setTotal(value);
    clearFeedback();
    const nextTotal = Math.trunc(Number(value));
    if (Number.isFinite(nextTotal) && nextTotal > 0) {
      setProgress(current => String(Math.max(0, Math.min(nextTotal, Math.trunc(Number(current) || 0)))));
    }
  }

  function onStatusChange(nextStatus: Status) {
    clearFeedback();
    const totalNum = Number(total);
    const progressNum = Math.max(0, Math.trunc(Number(progress) || 0));
    const safeTotal = Number.isInteger(totalNum) && totalNum >= 1 ? totalNum : entry.total;
    const desiredProgress = nextStatus === "planned" ? 0 : Math.min(progressNum, safeTotal);
    const plan = planTransition(
      { status: entry.status, progress: entry.progress, total: entry.total },
      { status: nextStatus, progress: desiredProgress, total: safeTotal },
    );
    if (!plan.ok) { setNotice({ kind: "error", text: plan.error }); return; }
    const apply = () => {
      setStatus(plan.status);
      setProgress(String(plan.progress));
      setTotal(String(plan.total));
    };
    if (plan.requiresConfirm) {
      setPendingConfirm({ message: plan.requiresConfirm.message, commit: apply });
      return;
    }
    apply();
  }

  async function fetchReference() {
    const query = lookupTitle.trim();
    if (!query) { setNotice({ kind: "error", text: "Enter a title to look up." }); return; }
    setFetching(true);
    setNotice(null);
    try {
      const response = await fetch(`/api/reference?title=${encodeURIComponent(query)}&type=${entry.type}`);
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
      const nextTotal = typeof ref.total === "number" && ref.total > 0 ? ref.total : undefined;
      if (ref.title) setTitle(ref.title);
      if (nextTotal !== undefined) {
        setTotal(String(nextTotal));
        setProgress(current => String(Math.min(nextTotal, Math.max(0, Math.trunc(Number(current) || 0)))));
      }
      if (isAnime) {
        if (typeof ref.seasons === "number") setSeasons(String(ref.seasons));
      } else if (typeof ref.volumes === "number") {
        setVolumes(String(ref.volumes));
      }
      if (ref.status) {
        setStatus(ref.status);
        if (ref.status === "completed" && nextTotal !== undefined) setProgress(String(nextTotal));
      }
      if (ref.genres?.length) setGenres(Array.from(new Set(ref.genres)));
      if (ref.cover && isHttpUrl(ref.cover)) { setCover({ kind: "remote", url: ref.cover }); setCoverUrl(ref.cover); }
      if (ref.synopsis) setSynopsis(ref.synopsis);
      if (typeof ref.year === "number" && Number.isInteger(ref.year) && ref.year >= 1900 && ref.year <= 2200) setYear(String(ref.year));
      setSaved(false);
      setNotice({ kind: "info", text: sourceMessage(payload.source ?? "local", true) });
    } catch {
      setNotice({ kind: "error", text: "Could not reach the lookup service. Try again, or fill the fields by hand." });
    } finally {
      setFetching(false);
    }
  }

  function onUrlChange(value: string, target: "cover" | "panel") {
    clearFeedback();
    if (target === "cover") {
      setCoverUrl(value);
      setCover(value.trim() && isHttpUrl(value) ? { kind: "remote", url: value.trim() } : null);
    } else {
      setPanelUrl(value);
      setPanel(value.trim() && isHttpUrl(value) ? { kind: "remote", url: value.trim() } : null);
    }
  }

  async function onImageFile(file: File | undefined, target: "cover" | "panel") {
    if (!file) return;
    const check = validateImageFile(file);
    if (!check.ok) { setNotice({ kind: "error", text: check.error }); return; }
    setUploading(target);
    setNotice(null);
    try {
      const stored = await putImageFile(file);
      if (target === "cover") { setCover({ kind: "local", assetId: stored.id }); setCoverUrl(""); }
      else { setPanel({ kind: "local", assetId: stored.id }); setPanelUrl(""); }
      setSaved(false);
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? error.message : "Could not store the image in this browser." });
    } finally {
      setUploading(null);
    }
  }

  function removeImage(target: "cover" | "panel") {
    clearFeedback();
    if (target === "cover") { setCover(null); setCoverUrl(""); }
    else { setPanel(null); setPanelUrl(""); }
  }

  function applyCandidate(candidate: Entry) {
    const result = changeEntry(entry.id, candidate, { confirmed: true });
    if (!result.ok) { setNotice({ kind: "error", text: result.error }); setSaved(false); return; }
    if (!result.save.ok) {
      setNotice({ kind: "error", text: result.save.error ?? "Save failed. Changes are in memory only." });
      setSaved(false);
      return;
    }
    setTitle(candidate.title);
    setTotal(String(candidate.total));
    setStatus(candidate.status);
    setProgress(String(candidate.progress));
    setScore(candidate.score === null ? "" : String(candidate.score));
    setCover(candidate.cover ?? null);
    setCoverUrl(candidate.cover?.kind === "remote" ? candidate.cover.url : "");
    setPanel(candidate.panel ?? null);
    setPanelUrl(candidate.panel?.kind === "remote" ? candidate.panel.url : "");
    setSynopsis(candidate.synopsis);
    setNotes(candidate.notes ?? "");
    setYear(String(candidate.year));
    if (isAnime) setSeasons(candidate.seasons !== undefined ? String(candidate.seasons) : "");
    else setVolumes(candidate.volumes !== undefined ? String(candidate.volumes) : "");
    setGenres(candidate.genres);
    setNotice(null);
    setSaved(true);
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    clearFeedback();
    if (coverUrl.trim() && !isHttpUrl(coverUrl)) { setNotice({ kind: "error", text: "Cover must be an http(s) image link or an uploaded image." }); return; }
    if (panelUrl.trim() && !isHttpUrl(panelUrl)) { setNotice({ kind: "error", text: "Panel must be an http(s) image link or an uploaded image." }); return; }

    const totalNum = Number(total);
    const progressNum = Number(progress);
    const plan = planTransition(entry, { status, progress: progressNum, total: totalNum });
    if (!plan.ok) { setNotice({ kind: "error", text: plan.error }); return; }

    const countText = countValue.trim();
    const countNum = countText === "" ? undefined : Number(countText);
    const scoreText = score.trim();
    const raw = {
      id: entry.id,
      title: title.trim(),
      type: entry.type,
      status: plan.status,
      progress: plan.progress,
      total: plan.total,
      ...(isAnime ? { seasons: countNum } : { volumes: countNum }),
      cover: cover ?? null,
      panel: panel ?? null,
      score: scoreText === "" ? null : Number(scoreText),
      favorite: entry.favorite,
      year: Number(year),
      format: entry.format || formatDefault(entry.type),
      genres,
      synopsis: synopsis.trim(),
      notes,
      art: entry.art,
    };
    const validated = validateEntryInput(raw);
    if (!validated.ok) {
      setNotice({ kind: "error", text: validated.errors.join(" ") });
      return;
    }
    const candidate = validated.value;
    if (plan.requiresConfirm) {
      setPendingConfirm({ message: plan.requiresConfirm.message, commit: () => applyCandidate(candidate) });
      return;
    }
    applyCandidate(candidate);
  }

  const coverPreviewBroken = Boolean(coverPreview.src && failedPreview === coverPreview.src);
  const panelPreviewBroken = Boolean(panelPreview.src && failedPanelPreview === panelPreview.src);
  const errorId = "entry-editor-error";

  return <>
    <form className="edit-form" onSubmit={handleSubmit} noValidate>
      <div className="reference-row full">
        <label className="search-input"><Wand2 size={16}/><input value={lookupTitle} onChange={event => setLookupTitle(event.target.value)} placeholder="Look up a title on AniList" aria-label="Reference title"/></label>
        <Button type="button" onClick={fetchReference} disabled={fetching}>{fetching ? "Looking up…" : "Fetch reference"}</Button>
      </div>
      <p className="reference-note full">Title lookup asks AniList from the app server. If AniList is unreachable, it uses the local catalog for the same media type. Check the results and edit them before you save.</p>
      {notice && <p className={`form-message full is-${notice.kind}`} role={notice.kind === "error" ? "alert" : "status"} id={errorId}>{notice.text}</p>}

      <label className="field-label">{entry.type === "anime" ? "Anime" : entry.type === "manga" ? "Manga" : entry.type === "manhua" ? "Manhua" : "Manhwa"} name<input value={title} onChange={event => { setTitle(event.target.value); clearFeedback(); }} required maxLength={120}/></label>
      <label className="field-label">Status<select value={status} onChange={event => onStatusChange(event.target.value as Status)}>{statusList.map(value => <option key={value} value={value}>{statusLabels[value]}</option>)}</select></label>

      <label className="field-label">{totalLabel(entry.type)}<input type="number" min={1} max={100000} step={1} value={total} onChange={event => onTotalChange(event.target.value)} required/></label>
      <label className="field-label">{countLabel(entry.type)}<input type="number" min={0} max={200} step={1} value={countValue} onChange={event => { setCountValue(event.target.value); clearFeedback(); }} placeholder="0"/></label>

      <label className="field-label">{progressLabel(entry.type)}<input type="number" min={0} max={Math.max(1, Number(total) || entry.total)} step={1} value={progress} onChange={event => { setProgress(event.target.value); clearFeedback(); }} required/></label>
      <label className="field-label">Release year<input type="number" min={1900} max={2200} step={1} value={year} onChange={event => { setYear(event.target.value); clearFeedback(); }} required/></label>
      <label className="field-label">Score (1–10)<input type="number" min={1} max={10} step={1} value={score} onChange={event => { setScore(event.target.value); clearFeedback(); }} placeholder="Not rated"/></label>

      <div className="field-label full">Cover
        <div className="photo-row">
          {coverPreview.src && !coverPreviewBroken
            ? <div className="photo-preview"><Image src={coverPreview.src} alt={`Cover preview for ${title || entry.title}`} width={156} height={234} unoptimized onError={() => setFailedPreview(coverPreview.src)}/></div>
            : <div className="photo-preview is-empty"><ImagePlus size={20}/></div>}
          <div className="photo-fields">
            <input
              value={cover?.kind === "local" ? "Uploaded image (stored in this browser)" : coverUrl}
              readOnly={cover?.kind === "local"}
              onChange={event => onUrlChange(event.target.value, "cover")}
              placeholder="Image URL (https://…)"
              aria-label="Cover image URL"
            />
            <div className="photo-actions">
              <label className="button photo-upload">Upload cover<input type="file" accept="image/jpeg,image/png,image/webp,image/avif" disabled={uploading === "cover"} onChange={event => { const file = event.target.files?.[0]; event.currentTarget.value = ""; void onImageFile(file, "cover"); }}/></label>
              {(cover || coverUrl) && <Button type="button" onClick={() => removeImage("cover")}>Remove cover</Button>}
            </div>
            <p className="field-hint">JPEG, PNG, WebP or AVIF. Maximum 2 MB. Images over 2000 px are scaled down before saving. Uploaded images stay in this browser. {uploading === "cover" ? "Storing image…" : ""}</p>
          </div>
        </div>
      </div>

      {entry.type === "manga" && <div className="field-label full">Manga panel
        <div className="photo-row">
          {panelPreview.src && !panelPreviewBroken
            ? <div className="photo-preview is-panel"><Image src={panelPreview.src} alt={`Manga panel preview for ${title || entry.title}`} width={320} height={200} unoptimized onError={() => setFailedPanelPreview(panelPreview.src)}/></div>
            : <div className="photo-preview is-panel is-empty"><ImagePlus size={20}/></div>}
          <div className="photo-fields">
            <input
              value={panel?.kind === "local" ? "Uploaded panel image (stored in this browser)" : panelUrl}
              readOnly={panel?.kind === "local"}
              onChange={event => onUrlChange(event.target.value, "panel")}
              placeholder="Panel image URL (https://…)"
              aria-label="Manga panel image URL"
            />
            <div className="photo-actions">
              <label className="button photo-upload">Upload panel<input type="file" accept="image/jpeg,image/png,image/webp,image/avif" disabled={uploading === "panel"} onChange={event => { const file = event.target.files?.[0]; event.currentTarget.value = ""; void onImageFile(file, "panel"); }}/></label>
              {(panel || panelUrl) && <Button type="button" onClick={() => removeImage("panel")}>Remove panel</Button>}
            </div>
            <p className="field-hint">Shown behind this title on the Manga library page. Leave it empty to use the cover collage. JPEG, PNG, WebP or AVIF, maximum 2 MB. Images over 2000 px are scaled down before saving.</p>
          </div>
        </div>
      </div>}

      <div className="field-label full">Genres
        <div className="genre-picker" role="group" aria-label="Genres">
          {allGenres.map(genre => {
            const selected = genres.includes(genre);
            return <button type="button" key={genre} className={`chip ${selected ? "is-selected" : ""}`} aria-pressed={selected} onClick={() => toggleGenre(genre)}>{genre}</button>;
          })}
        </div>
      </div>

      <label className="field-label full">Synopsis<textarea value={synopsis} onChange={event => { setSynopsis(event.target.value); clearFeedback(); }} rows={3} maxLength={5000}/></label>
      <label className="field-label full">Personal notes<textarea value={notes} onChange={event => { setNotes(event.target.value); clearFeedback(); }} rows={3} maxLength={5000}/></label>

      <div className="form-actions full">
        <Button variant="primary" type="submit" disabled={uploading !== null}>Save changes</Button>
        <Button type="button" onClick={onDelete}><Trash2 size={14}/> Delete title</Button>
        {saved && <span role="status" className="notice">Changes saved locally</span>}
      </div>
    </form>
    {pendingConfirm && <Dialog open onOpenChange={open => { if (!open) setPendingConfirm(null); }} title="Confirm status change">
      <p className="sheet-copy">{pendingConfirm.message}</p>
      <div className="actions">
        <Button onClick={() => setPendingConfirm(null)}>Cancel</Button>
        <Button variant="primary" onClick={() => { const action = pendingConfirm.commit; setPendingConfirm(null); action(); }}>Confirm</Button>
      </div>
    </Dialog>}
  </>;
}

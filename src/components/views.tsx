"use client";
import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ArrowLeft, ArrowRight, Heart, Monitor, Moon, Plus, RotateCcw, Search, SlidersHorizontal, Star, Sun } from "lucide-react";
import { getBackupReminder, markBackup, resetDemo, restoreBackup, undoActivity, updateDemo, useDemoStore, type ThemePreference } from "@/lib/demo-store";
import { demoEntries } from "@/data/demo";
import { LARGE_EXPORT_BYTES, LARGE_IMPORT_BYTES, MAX_IMPORT_FILE_BYTES, createBackup, validateBackup, type BackupFile } from "@/lib/backup";
import type { ActivityItem, Entry, MediaType, Status } from "@/types/library";
import { statusLabels, unit } from "@/types/library";
import { ArtworkScene } from "./artwork";
import { Button, Dialog } from "./ui";
import { EntryEditor } from "./entry-editor";
import { ManualAddDialog } from "./manual-add";
import { changeEntry, EmptyState, MediaGrid, ProgressDialog, StatusBadge } from "./media";
import { MangaGallery } from "./manga-gallery";
import { Counter, DonutChart, ProgressDial, Rail, Ring, WordSwap, useReduced, useStagger } from "./anime-motion";
import { useCoverAccent } from "@/lib/cover-accent";
import { switchTheme } from "@/lib/theme-transition";

const statuses: Status[] = ["planned", "in_progress", "completed", "on_hold", "dropped"];

function Summary({ entries }: { entries: Entry[] }) {
  const stats = [
    { label: "Anime titles", value: entries.filter(entry => entry.type === "anime").length },
    { label: "Manga titles", value: entries.filter(entry => entry.type === "manga").length },
    { label: "Manhwa titles", value: entries.filter(entry => entry.type === "manhwa").length },
    { label: "Manhua titles", value: entries.filter(entry => entry.type === "manhua").length },
    { label: "In progress", value: entries.filter(entry => entry.status === "in_progress").length },
    { label: "Completed", value: entries.filter(entry => entry.status === "completed").length },
  ];
  return <div className="ledger" data-reveal>{stats.map((stat, index) => <div className="ledger-cell" key={stat.label}>
    <span className="ledger-label">{index + 1} — {stat.label}</span>
    <strong className="ledger-num"><Counter value={stat.value}/></strong>
  </div>)}</div>;
}

const activityKindLabels: Record<ActivityItem["kind"], string> = { progress: "Progress", status: "Status", completed: "Completed", added: "Added" };
const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function activityDate(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return `${monthNames[date.getMonth()]} ${date.getDate()}`;
}

const JOURNAL_PAGE_SIZE = 6;
const HERO_ADVANCE_MS = 5000;

function shuffled<T>(items: T[]): T[] {
  const next = [...items];
  for (let index = next.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    [next[index], next[swap]] = [next[swap], next[index]];
  }
  return next;
}

/* One random order per page visit, kept out of the server render so hydration starts in the same order. */
let homeOrder: string[] | null = null;
function subscribeHomeOrder() { return () => {}; }
function getHomeOrder() {
  if (!homeOrder) homeOrder = shuffled(demoEntries.map(entry => entry.id));
  return homeOrder;
}
function getServerHomeOrder() { return null; }

function ActivityTimeline({ entries, activity }: { entries: Entry[]; activity: ActivityItem[] }) {
  const [progressId, setProgressId] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const listRef = useRef<HTMLOListElement>(null);
  const pageCount = Math.max(1, Math.ceil(activity.length / JOURNAL_PAGE_SIZE));
  const currentPage = Math.min(page, pageCount - 1);
  const items = activity.slice(currentPage * JOURNAL_PAGE_SIZE, (currentPage + 1) * JOURNAL_PAGE_SIZE);
  useStagger(listRef, `${currentPage}:${items.map(item => item.id).join(",")}`, "[data-stagger]", true);
  if (!items.length) return <EmptyState title="Nothing logged yet"><p>Update progress on a title to open the journal.</p></EmptyState>;
  const progressEntry = progressId ? entries.find(entry => entry.id === progressId) : undefined;
  return <>
    <ol className="journal" ref={listRef}>
      {items.map(item => {
        const entry = entries.find(candidate => candidate.id === item.entryId);
        const exists = Boolean(entry);
        const content = <>
          <span className="journal-node" aria-hidden="true"/>
          <span className="journal-kind">{activityKindLabels[item.kind]}</span>
          <span className="journal-main"><strong>{item.title}</strong><span className="journal-detail">{item.detail}</span></span>
          <time className="journal-date" dateTime={item.at}>{activityDate(item.at)}</time>
        </>;
        const canUndo = exists && Boolean(item.undo);
        return <li key={item.id} className={`journal-row kind-${item.kind}`} data-stagger data-stagger-id={item.id}>
          {exists ? <Link className="journal-link" href={`/title/${item.entryId}`}>{content}</Link> : <div className="journal-link">{content}</div>}
          {(entry || canUndo) && <div className="journal-actions">
            {entry && <ProgressDial value={entry.total ? entry.progress / entry.total : 0} size={30} label={`Update progress for ${item.title}`} onClick={() => setProgressId(item.entryId)}/>}
            {canUndo && <button type="button" className="undo-btn" aria-label={`Undo ${activityKindLabels[item.kind].toLowerCase()} change on ${item.title}`} onClick={() => undoActivity(item.id)}><RotateCcw size={16} strokeWidth={1.5}/> Undo</button>}
          </div>}
        </li>;
      })}
    </ol>
    {activity.length > JOURNAL_PAGE_SIZE && <div className="journal-more journal-pager">
      <button type="button" className="button button-ghost" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Previous</button>
      <span className="meta-label muted" aria-live="polite">Page {currentPage + 1} of {pageCount} · {activity.length} entries</span>
      <button type="button" className="button button-ghost" disabled={currentPage >= pageCount - 1} onClick={() => setPage(currentPage + 1)}>Next</button>
    </div>}
    {progressEntry && <ProgressDialog entry={progressEntry} open onOpenChange={open => { if (!open) setProgressId(null); }}/>}
  </>;
}

export function Dashboard() {
  const { entries, activity } = useDemoStore();
  const order = useSyncExternalStore(subscribeHomeOrder, getHomeOrder, getServerHomeOrder);
  const [activeIndex, setActiveIndex] = useState(0);
  const [progressOpen, setProgressOpen] = useState(false);
  const [dragX, setDragX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focusPaused, setFocusPaused] = useState(false);
  const [announcement, setAnnouncement] = useState({ text: "", seq: 0 });
  const dragStart = useRef<{ x: number; id: number } | null>(null);
  const dragged = useRef(false);
  const reduced = useReduced();
  const byId = new Map(entries.map(entry => [entry.id, entry]));
  const homeEntries = order
    ? [...order.flatMap(id => { const entry = byId.get(id); return entry ? [entry] : []; }), ...entries.filter(entry => !order.includes(entry.id))]
    : entries;
  const activePos = homeEntries.length ? activeIndex % homeEntries.length : 0;
  const active = homeEntries[activePos];
  useCoverAccent(active?.cover, active?.art);
  function announceSlide(index: number) {
    const entry = homeEntries[index];
    if (!entry) return;
    setAnnouncement(current => ({ text: `${index + 1} of ${homeEntries.length}: ${entry.title}`, seq: current.seq + 1 }));
  }
  function selectSlide(index: number) {
    if (!homeEntries.length) return;
    const next = ((index % homeEntries.length) + homeEntries.length) % homeEntries.length;
    setActiveIndex(next);
    announceSlide(next);
  }
  function move(direction: number) {
    if (!homeEntries.length) return;
    selectSlide(activePos + direction);
  }
  function startDrag(event: React.PointerEvent<HTMLDivElement>) {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if ((event.target as HTMLElement).closest(".hero-save")) return;
    if (dragStart.current) return;
    dragStart.current = { x: event.clientX, id: event.pointerId };
    dragged.current = false;
    if (event.pointerType === "touch") setDragging(true);
  }
  function moveDrag(event: React.PointerEvent<HTMLDivElement>) {
    const start = dragStart.current;
    if (!start || start.id !== event.pointerId) return;
    const delta = event.clientX - start.x;
    if (!dragged.current && Math.abs(delta) > 6) {
      dragged.current = true;
      setDragging(true);
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    if (dragged.current) setDragX(delta);
  }
  function endDrag(event: React.PointerEvent<HTMLDivElement>) {
    const start = dragStart.current;
    if (!start || start.id !== event.pointerId) return;
    const delta = event.clientX - start.x;
    dragStart.current = null;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    setDragX(0);
    if (dragged.current) {
      const threshold = Math.min(68, Math.max(28, event.currentTarget.clientWidth * 0.07));
      if (Math.abs(delta) >= threshold) move(delta > 0 ? -1 : 1);
      window.setTimeout(() => { dragged.current = false; }, 0);
    }
  }
  function cancelDrag(event: React.PointerEvent<HTMLDivElement>) {
    dragStart.current = null;
    dragged.current = false;
    setDragging(false);
    setDragX(0);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  }
  const autoPaused = hovered || focusPaused || reduced || dragging;
  useEffect(() => {
    if (!homeEntries.length || autoPaused) return;
    let timer = 0;
    const schedule = () => {
      window.clearTimeout(timer);
      if (document.hidden) return;
      timer = window.setTimeout(() => setActiveIndex((activePos + 1) % homeEntries.length), HERO_ADVANCE_MS);
    };
    schedule();
    document.addEventListener("visibilitychange", schedule);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [activePos, homeEntries.length, autoPaused]);
  if (!active) return <>
    <header className="page-head" data-reveal>
      <div><h1 className="display">Your archive</h1></div>
    </header>
    <EmptyState title="Your collection is empty"><p>Add a title in a library to start your journal.</p></EmptyState>
  </>;
  const activePercent = active.total ? Math.max(0, Math.min(1, active.progress / active.total)) : 0;
  const remaining = Math.max(0, active.total - active.progress);
  const nowLabel = active.status === "in_progress" ? `Now ${active.type === "anime" ? "watching" : "reading"}` : active.status === "planned" ? "Up next" : active.status === "completed" ? "Finished" : active.status === "on_hold" ? "On hold" : "Dropped";
  const latestActivity = activity
    .filter(item => item.entryId === active.id)
    .reduce<ActivityItem | null>((latest, item) => (!latest || Date.parse(item.at) > Date.parse(latest.at) ? item : latest), null);
  const updatedAt = active.updatedAt && !Number.isNaN(Date.parse(active.updatedAt)) ? active.updatedAt : null;
  const lastTouched = updatedAt && (!latestActivity || Date.parse(updatedAt) > Date.parse(latestActivity.at))
    ? { label: "Updated", at: updatedAt }
    : latestActivity ? { label: activityKindLabels[latestActivity.kind], at: latestActivity.at } : null;
  return <>
    <header className="page-head" data-reveal>
      <div><h1 className="display">Your archive</h1></div>
    </header>
    <article className="hero" data-reveal>
      <div className="hero-copy">
        <p className="hero-status">{nowLabel}</p>
        <h2 className="hero-title"><WordSwap key={active.id} text={active.title}/></h2>
        <p className="meta-line">{active.format} <span>/</span> {active.year} <span>/</span> {active.genres.join(" / ")}</p>
        <div className="hero-progress">
          <div className="hero-progress-copy">
            <div className="spread"><span className="muted">Progress</span><strong><Counter value={active.progress}/> / {active.total} {unit(active.type)}</strong></div>
            <Rail value={activePercent}/>
            <span className="muted">{remaining ? <><Counter value={remaining}/> {unit(active.type)} to go</> : "All caught up"}</span>
          </div>
          <dl className="hero-facts">
            <div className="hero-fact"><dt>Rating</dt><dd>{active.score !== null ? <span className="hero-rating"><Star size={14} fill="currentColor"/> {active.score} / 10</span> : "Not rated"}</dd></div>
            <div className="hero-fact"><dt>Last activity</dt><dd>{lastTouched ? `${lastTouched.label} · ${activityDate(lastTouched.at)}` : "No activity yet"}</dd></div>
          </dl>
          {active.notes && <p className="hero-note">{active.notes}</p>}
        </div>
        <div className="actions"><Button variant="primary" onClick={() => setProgressOpen(true)}><Plus size={16} strokeWidth={1.5}/> Update progress</Button><Link className="button button-outline" href={`/title/${active.id}`}>View details <ArrowRight size={16} strokeWidth={1.5}/></Link></div>
      </div>
      <div className="hero-fan" role="group" aria-roledescription="carousel" aria-label="Featured titles" tabIndex={0} onKeyDown={event => { if (event.key === "ArrowLeft") { event.preventDefault(); move(-1); } if (event.key === "ArrowRight") { event.preventDefault(); move(1); } }} onPointerEnter={event => { if (event.pointerType === "mouse") setHovered(true); }} onPointerLeave={event => { if (event.pointerType === "mouse") setHovered(false); }} onFocusCapture={event => { if (event.target instanceof HTMLElement && event.target.matches(":focus-visible")) setFocusPaused(true); }} onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocusPaused(false); }}>
        <div className="hero-deck">
          <div className={`hero-stage${dragX ? " is-dragging" : ""}`} style={{ "--drag": `${dragX}px` } as React.CSSProperties} onPointerDown={startDrag} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={cancelDrag} onDragStart={event => event.preventDefault()}>
            {homeEntries.map((entry, index) => {
              let offset = index - activePos;
              if (offset > homeEntries.length / 2) offset -= homeEntries.length;
              if (offset < -homeEntries.length / 2) offset += homeEntries.length;
              const distance = Math.abs(offset);
              if (distance > 2) return null;
              const sign = Math.sign(offset);
              const style = {
                "--x": `${sign * [0, 58, 100][distance]}%`,
                "--y": `${[0, 2, 6][distance]}%`,
                "--r": `${sign * [0, 4, 7][distance]}deg`,
                "--s": String([1, .84, .68][distance]),
                "--o": String([1, .98, .9][distance]),
                "--sat": String([1, .98, .94][distance]),
                "--br": String([1, .9, .82][distance]),
                zIndex: 5 - distance,
              } as React.CSSProperties;
              if (distance === 0) return <div key={entry.id} className="hero-card is-active" style={style}>
                <Link className="hero-card-link" href={`/title/${entry.id}`} aria-label={`Open ${entry.title}`} onClick={event => { if (dragged.current) event.preventDefault(); }}>
                  <ArtworkScene art={entry.art} entryId={entry.id} poster cover={entry.cover} eager/>
                </Link>
                <button type="button" className="hero-save" aria-label={entry.favorite ? `Remove ${entry.title} from favorites` : `Save ${entry.title} to favorites`} aria-pressed={entry.favorite} onClick={() => changeEntry(entry.id, { favorite: !entry.favorite })}><Heart size={16} strokeWidth={1.5} fill={entry.favorite ? "currentColor" : "none"}/><span>{entry.favorite ? "Saved" : "Save"}</span></button>
              </div>;
              return <button key={entry.id} type="button" className="hero-card" style={style} aria-label={`Show ${entry.title}`} onClick={() => { if (!dragged.current) selectSlide(index); }}>
                <ArtworkScene art={entry.art} entryId={entry.id} poster cover={entry.cover}/>
              </button>;
            })}
          </div>
          <div className="hero-fan-controls">
            <button type="button" className="hero-arrow" aria-label="Previous title" onClick={() => move(-1)}><ArrowLeft size={16} strokeWidth={1.5}/></button>
            <span className="mono hero-count">{activePos + 1} / {homeEntries.length}</span>
            <button type="button" className="hero-arrow" aria-label="Next title" onClick={() => move(1)}><ArrowRight size={16} strokeWidth={1.5}/></button>
          </div>
          <span className="sr-only" role="status" aria-live="polite" aria-atomic="true"><span key={announcement.seq}>{announcement.text}</span></span>
        </div>
      </div>
      {progressOpen && <ProgressDialog entry={active} open onOpenChange={setProgressOpen}/>}
    </article>
    <Summary entries={entries}/>
    <section className="block" data-reveal>
      <div className="block-head"><h2>Collection shelf</h2><Link className="link-more" href="/anime">Browse library <ArrowRight size={16} strokeWidth={1.5}/></Link></div>
      <MediaGrid entries={homeEntries.slice(0, 4)} className="grid-home"/>
    </section>
    <section className="block" data-reveal>
      <div className="block-head"><h2>Recent activity</h2><span className="meta-label">Tracking journal — {activity.length} entries</span></div>
      <ActivityTimeline entries={entries} activity={activity}/>
    </section>
  </>;
}

export function LibraryView({ type }: { type: MediaType }) {
  const { entries, activity } = useDemoStore();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<Status | "all">("all");
  const [favorites, setFavorites] = useState(false);
  const [sort, setSort] = useState("recent");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const filtered = entries.filter(entry => entry.type === type && (status === "all" || entry.status === status) && (!favorites || entry.favorite) && entry.title.toLowerCase().includes(query.toLowerCase()));
  const journalTime = new Map<string, number>();
  for (const item of activity) {
    const time = Date.parse(item.at);
    if (Number.isNaN(time)) continue;
    journalTime.set(item.entryId, Math.max(journalTime.get(item.entryId) ?? 0, time));
  }
  const lastUpdated = (entry: Entry) => {
    const own = entry.updatedAt ? Date.parse(entry.updatedAt) : NaN;
    return Math.max(Number.isNaN(own) ? 0 : own, journalTime.get(entry.id) ?? 0);
  };
  if (sort === "title") filtered.sort((a, b) => a.title.localeCompare(b.title));
  if (sort === "score") filtered.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  if (sort === "updated") filtered.sort((a, b) => lastUpdated(b) - lastUpdated(a) || a.title.localeCompare(b.title));
  const name = type === "anime" ? "Anime" : "Manga";
  const spotlight = entries.find(entry => entry.type === "anime" && entry.status === "in_progress");
  useCoverAccent(type === "anime" ? spotlight?.cover : undefined, type === "anime" ? spotlight?.art : undefined);
  const spotlightPercent = spotlight?.total ? Math.min(1, spotlight.progress / spotlight.total) : 0;
  return <>
    <header className="page-head" data-reveal>
      <div><p className="eyebrow"><i/>{name} collection</p><h1 className="display">{name} library</h1></div>
      <div className="head-side"><p className="lede">{type === "anime" ? "What you are watching, and how far you are" : "Your manga collection, arranged like a shelf"}</p><div className="actions">{type === "manga" && <Button aria-expanded={filtersOpen} onClick={() => setFiltersOpen(!filtersOpen)}><SlidersHorizontal size={16}/> Filters</Button>}<Button variant="primary" onClick={() => setManualOpen(true)}><Plus size={16}/> Add title</Button></div></div>
    </header>
    {notice && <p className="notice" role="status">{notice}</p>}
    {type === "anime" && spotlight && <section className="spotlight" data-reveal>
      <div className="spotlight-art"><ArtworkScene art={spotlight.art} entryId={spotlight.id} cover={spotlight.cover} eager/></div>
      <div className="spotlight-copy">
        <p className="eyebrow accent"><i/>Currently watching</p>
        <h2>{spotlight.title}</h2>
        <p className="meta-line">{spotlight.format} <span>/</span> {spotlight.year} <span>/</span> {spotlight.genres.join(" / ")}</p>
        <div className="spotlight-bar"><div className="spread"><span className="meta-label muted">Progress</span><strong><Counter value={spotlight.progress}/> / {spotlight.total} {unit(spotlight.type)}</strong></div><Rail value={spotlightPercent}/></div>
        <div className="actions"><Link href={`/title/${spotlight.id}`} className="button button-outline">Open title <ArrowRight size={16}/></Link></div>
      </div>
    </section>}
    <div className="library-bar" data-reveal>
      {(type !== "manga" || filtersOpen) && <>
        <div className="chips-row" aria-label="Filter by status">{(["all", ...statuses] as const).map(value => <button key={value} className={`chip ${status === value ? "is-selected" : ""}`} aria-pressed={status === value} onClick={() => setStatus(value)}>{value === "all" ? "All titles" : statusLabels[value]}</button>)}</div>
        <div className="toolbar">
          <label className="search-input"><Search size={16}/><input placeholder="Search" aria-label="Search library" value={query} onChange={event => setQuery(event.target.value)}/></label>
          <button type="button" className={`chip ${favorites ? "is-selected" : ""}`} aria-pressed={favorites} onClick={() => setFavorites(!favorites)}><Heart size={16} fill={favorites ? "currentColor" : "none"}/> Favorites</button>
          <select aria-label="Sort titles" value={sort} onChange={event => setSort(event.target.value)}><option value="recent">Collection order</option><option value="updated">Last updated</option><option value="title">Title A–Z</option><option value="score">Highest score</option></select>
        </div>
      </>}
      <p className="result-count">{filtered.length} {filtered.length === 1 ? "title" : "titles"}</p>
    </div>
    {type === "manga" ? <MangaGallery entries={filtered}/> : filtered.length ? <div data-reveal><MediaGrid entries={filtered}/></div> : <EmptyState title="No matching titles"><p>Try clearing your filters or add a title to your collection.</p><Button onClick={() => { setQuery(""); setStatus("all"); setFavorites(false); }}>Clear filters</Button></EmptyState>}
    {manualOpen && <ManualAddDialog initialType={type} onOpenChange={setManualOpen} onAdded={(title, saved, error) => setNotice(saved ? `${title} added to your archive` : `${title} added in this tab only. ${error ?? "Save failed."}`)}/>}
  </>;
}

export function DetailView({ id }: { id: string }) {
  const { entries, hydrated } = useDemoStore();
  const entry = entries.find(candidate => candidate.id === id);
  const [deleting, setDeleting] = useState(false);
  const [progressOpen, setProgressOpen] = useState(false);
  useCoverAccent(entry?.cover, entry?.art);
  if (!entry) return <EmptyState title="Title not found"><p>This title is not in your local archive.</p><Link className="link-more" href="/dashboard">Return to dashboard <ArrowRight size={16}/></Link></EmptyState>;
  const percent = entry.total ? Math.max(0, Math.min(1, entry.progress / entry.total)) : 0;
  const remaining = Math.max(0, entry.total - entry.progress);
  const typeLabel = entry.type[0].toUpperCase() + entry.type.slice(1);
  const eyebrowMeta = [typeLabel, entry.format && entry.format.toLowerCase() !== entry.type.toLowerCase() ? entry.format : null, String(entry.year)].filter(Boolean).join(" — ");
  return <>
    <Link className="back-link" href={`/${entry.type}`}><ArrowLeft size={16}/> Back to {entry.type} library</Link>
    <section className="detail-grid" data-reveal>
      <div className="detail-poster"><ArtworkScene art={entry.art} entryId={entry.id} poster cover={entry.cover} eager/></div>
      <div className="detail-copy">
        <p className="eyebrow"><i/>{eyebrowMeta}</p>
        <h1>{entry.title}</h1>
        <div className="detail-status"><StatusBadge status={entry.status}/>{entry.score !== null && <span className="card-score"><Star size={16} fill="currentColor"/> {entry.score} / 10</span>}</div>
        <p className="synopsis">{entry.synopsis || "No synopsis added."}</p>
        <div className="chips">{entry.genres.map(genre => <span key={genre}>{genre}</span>)}</div>
        <Button onClick={() => changeEntry(id, { favorite: !entry.favorite })} aria-pressed={entry.favorite}><Heart size={16} fill={entry.favorite ? "currentColor" : "none"}/> {entry.favorite ? "In favorites" : "Add to favorites"}</Button>
      </div>
    </section>
    <section className="detail-progress" data-reveal>
      <Ring value={percent} size={108} stroke={5} label={`${Math.round(percent * 100)}% complete`}><strong><Counter value={Math.round(percent * 100)}/><small>%</small></strong></Ring>
      <div className="detail-progress-copy">
        <div className="spread"><span className="meta-label muted">Tracking progress</span><strong><Counter value={entry.progress}/> / {entry.total} {unit(entry.type)}</strong></div>
        <Rail value={percent}/>
        <div className="detail-progress-foot"><span className="meta-label muted">{remaining ? <><Counter value={remaining}/> {unit(entry.type)} to go</> : "All caught up"}</span><Button onClick={() => setProgressOpen(true)}><Plus size={16}/> Update progress</Button></div>
      </div>
    </section>
    {progressOpen && <ProgressDialog entry={entry} open onOpenChange={setProgressOpen}/>}
    <section className="block" data-reveal>
      <div className="block-head"><h2>Tracking details</h2><span className="meta-label">Local record</span></div>
      <EntryEditor key={`${entry.id}-${hydrated ? "ready" : "loading"}`} entry={entry} onDelete={() => setDeleting(true)}/>
    </section>
    {deleting && <Dialog open onOpenChange={setDeleting} title="Delete this title?"><p className="sheet-copy">Remove {entry.title} from your local archive? Local images are removed when no other title uses them.</p><div className="actions"><Button onClick={() => setDeleting(false)}>Cancel</Button><Button variant="primary" onClick={() => { updateDemo(state => ({ ...state, entries: state.entries.filter(item => item.id !== id) })); setDeleting(false); }}>Delete title</Button></div></Dialog>}
  </>;
}

export function StatisticsView() {
  const { entries } = useDemoStore();
  const rated = entries.filter(entry => entry.score !== null);
  const average = rated.length ? (rated.reduce((sum, entry) => sum + (entry.score ?? 0), 0) / rated.length).toFixed(1) : "—";
  const statusColors: Record<Status, string> = { planned: "var(--status-planned)", in_progress: "var(--status-in-progress)", completed: "var(--status-completed)", on_hold: "var(--status-on-hold)", dropped: "var(--status-dropped)" };
  const segments = statuses.map(value => ({ label: statusLabels[value], value: entries.filter(entry => entry.status === value).length, color: statusColors[value] }));
  const scoreCounts = Array.from({ length: 10 }, (_, i) => ({ score: i + 1, count: entries.filter(entry => entry.score === i + 1).length }));
  const maxScoreCount = Math.max(1, ...scoreCounts.map(item => item.count));
  const scoreSummary = scoreCounts.filter(item => item.count).map(item => `${item.score}: ${item.count}`).join(", ");
  return <>
    <header className="page-head" data-reveal>
      <div><p className="eyebrow"><i/>Statistics — Volume {entries.length}</p><h1 className="display">The numbers</h1></div>
      <div className="head-side"><p className="lede">A closer read of your collection, drawn from the same local journal</p></div>
    </header>
    <Summary entries={entries}/>
    <section className="block" data-reveal>
      <div className="block-head"><h2>Status distribution</h2><span className="meta-label">All titles</span></div>
      <div className="stats-grid">
        <DonutChart segments={segments} total={entries.length} label="Collection by status"><strong><Counter value={entries.length}/></strong><span>titles</span></DonutChart>
        <div className="legend">{segments.map(segment => <div className="legend-row" key={segment.label}><i style={{ background: segment.color }}/><span>{segment.label}</span><strong>{segment.value}</strong><small>{entries.length ? Math.round(segment.value / entries.length * 100) : 0}%</small></div>)}</div>
      </div>
    </section>
    <section className="block" data-reveal>
      <div className="block-head"><h2>Collection breakdown</h2><span className="meta-label">By medium and status</span></div>
      <div className="breakdown">
        {(["anime", "manga", "manhwa", "manhua"] as const).map(type => {
          const items = entries.filter(entry => entry.type === type);
          return <div className="breakdown-col" key={type}>
            <h3>{type[0].toUpperCase() + type.slice(1)}<span>{items.length} {items.length === 1 ? "title" : "titles"}</span></h3>
            {statuses.map(value => {
              const count = items.filter(entry => entry.status === value).length;
              return <div className="meter" key={value}><div className="meter-head"><span>{statusLabels[value]}</span><strong>{count}</strong></div><Rail value={items.length ? count / items.length : 0}/></div>;
            })}
          </div>;
        })}
      </div>
    </section>
    <section className="block" data-reveal>
      <div className="block-head"><h2>Personal score</h2><span className="meta-label">1 — 10 scale</span></div>
      <div className="score-hero"><Star size={26}/><strong>{rated.length ? <Counter value={Number(average)} decimals={1}/> : "—"}</strong><span>Average across {rated.length} rated {rated.length === 1 ? "title" : "titles"}</span></div>
      <div className="score-bars" role="img" aria-label={`Score distribution: ${scoreSummary || "no scores yet"}`}>
        {scoreCounts.map(item => <div className="score-col" key={item.score} title={`Score ${item.score}: ${item.count} ${item.count === 1 ? "title" : "titles"}`}>
          <span className={`score-count ${item.count ? "" : "is-empty"}`}>{item.count || "·"}</span>
          <div className="score-track"><div className={`score-fill ${item.count ? "" : "is-empty"}`} style={{ height: `${Math.max(4, item.count / maxScoreCount * 100)}%` }}/></div>
          <span className="score-tick">{item.score}</span>
        </div>)}
      </div>
    </section>
  </>;
}

function formatDateTime(iso: string | null) {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString();
}

function reminderHint(reminder: string) {
  if (reminder === "no-backup") return "Export a backup to keep this session after reload.";
  if (reminder === "changed") return "Changed since the last backup. Export a new backup to include recent changes.";
  return "Backups include titles, the journal, preferences, and local images.";
}

const themeOptions: { value: ThemePreference; label: string; hint: string; Icon: typeof Sun }[] = [
  { value: "dark", label: "Dark", hint: "Neutral charcoal surfaces with soft white text.", Icon: Moon },
  { value: "light", label: "Light", hint: "Neutral paper surfaces with dark ink text.", Icon: Sun },
  { value: "system", label: "Match system", hint: "Follows your device light or dark setting.", Icon: Monitor },
];

export function SettingsView() {
  const { compact, reduceMotion, theme, lastBackupAt, changedSinceBackup, entries, activity, lastSavedAt } = useDemoStore();
  const [resetOpen, setResetOpen] = useState(false);
  const [message, setMessage] = useState<{ kind: "info" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState<"export" | "import" | null>(null);
  const [pendingImport, setPendingImport] = useState<{ backup: BackupFile; titles: number; images: number; sizeMB: number } | null>(null);
  const [importError, setImportError] = useState("");

  const lastSaved = formatDateTime(lastSavedAt);
  const lastBackup = formatDateTime(lastBackupAt);
  const backupReminder = getBackupReminder({ entries, activity, lastBackupAt, changedSinceBackup });
  const activeTheme = themeOptions.find(option => option.value === theme) ?? themeOptions[0];

  async function exportArchive() {
    setBusy("export");
    setMessage(null);
    try {
      const backup = await createBackup({ entries, activity, compact, reduceMotion });
      const text = JSON.stringify(backup);
      const blob = new Blob([text], { type: "application/json" });
      const bytes = blob.size;
      const sizeMB = bytes / (1024 * 1024);
      const fileName = `panel-x-pixel-backup-${backup.exportedAt.slice(0, 10)}.json`;
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      const saved = markBackup();
      const base = `Backup downloaded (${entries.length} ${entries.length === 1 ? "title" : "titles"}, ${sizeMB.toFixed(1)} MB).`;
      if (!saved.ok) {
        setMessage({ kind: "error", text: `${base} The backup time could not be saved: ${saved.error}` });
      } else if (bytes > LARGE_EXPORT_BYTES) {
        setMessage({ kind: "info", text: `${base} The file is large because it includes local images.` });
      } else {
        setMessage({ kind: "info", text: base });
      }
    } catch (error) {
      setMessage({ kind: "error", text: error instanceof Error ? error.message : "Could not create the backup. Try again." });
    } finally {
      setBusy(null);
    }
  }

  async function onImportFile(file: File | undefined) {
    if (!file) return;
    setMessage(null);
    setImportError("");
    if (file.size > MAX_IMPORT_FILE_BYTES) {
      setMessage({ kind: "error", text: "This backup file is too large. The limit is 50 MB." });
      return;
    }
    setBusy("import");
    try {
      let text: string;
      try { text = await file.text(); } catch {
        setMessage({ kind: "error", text: "Could not read the selected file." });
        return;
      }
      let parsed: unknown;
      try { parsed = JSON.parse(text); } catch {
        setMessage({ kind: "error", text: "This file is not valid JSON." });
        return;
      }
      const checked = validateBackup(parsed);
      if (!checked.ok) {
        setMessage({ kind: "error", text: checked.errors[0] });
        return;
      }
      setPendingImport({
        backup: checked.value,
        titles: checked.value.archive.entries.length,
        images: checked.value.assets.length,
        sizeMB: file.size / (1024 * 1024),
      });
    } finally {
      setBusy(null);
    }
  }

  async function confirmImport() {
    if (!pendingImport) return;
    setBusy("import");
    setImportError("");
    const current = pendingImport;
    const result = await restoreBackup(current.backup);
    if (result.ok) {
      setPendingImport(null);
      setMessage({
        kind: "info",
        text: `Imported ${current.titles} ${current.titles === 1 ? "title" : "titles"} and ${result.imageCount} ${result.imageCount === 1 ? "image" : "images"}.`,
      });
    } else {
      setImportError(result.error || "Import failed. Your current archive was not changed.");
    }
    setBusy(null);
  }

  function handleReset() {
    const result = resetDemo();
    setResetOpen(false);
    if (result.ok) setMessage({ kind: "info", text: "Demo data reset." });
    else setMessage({ kind: "error", text: `Reset in this tab only. ${result.error}` });
  }

  return <>
    <header className="page-head" data-reveal>
      <div><p className="eyebrow"><i/>Settings — Demo</p><h1 className="display">Settings</h1></div>
      <div className="head-side"><p className="lede">Pick a look, manage demo data, and keep backups</p></div>
    </header>
    <section className="panel settings-panel settings-panel-appearance" data-reveal>
      <h2>Appearance</h2>
      <p>Choose a light or dark look. The change applies at once and is kept after reload.</p>
      <div className="theme-options" role="group" aria-label="Color theme">
        {themeOptions.map(({ value, label, Icon }) => <button key={value} type="button" data-theme-option={value} className={`theme-option${theme === value ? " is-selected" : ""}`} aria-pressed={theme === value} onClick={(event) => switchTheme(value, event.currentTarget)}><Icon size={16} strokeWidth={1.5}/><span>{label}</span></button>)}
      </div>
      <p className="field-hint">{activeTheme.hint}</p>
    </section>
    <section className="panel settings-panel settings-panel-display" data-reveal>
      <h2>Display preferences</h2>
      <label className="setting-row"><span>Compact library spacing<small>Show more titles in each row.</small></span><input type="checkbox" className="toggle" checked={compact} onChange={event => updateDemo(state => ({ ...state, compact: event.target.checked }))}/></label>
      <label className="setting-row"><span>Reduce motion<small>Turn off animated transitions.</small></span><input type="checkbox" className="toggle" checked={reduceMotion} onChange={event => updateDemo(state => ({ ...state, reduceMotion: event.target.checked }))}/></label>
    </section>
    <section className="panel settings-panel settings-panel-data" data-reveal>
      <h2>Demo data</h2>
      <p>Titles, progress, and notes stay in this tab until reload. Your theme choice is kept. Export a backup to keep this session, or import one to restore it.</p>
      <div className="data-rows">
        <div className="data-row">
          <span>Session status</span>
          <strong>Saved until reload</strong>
          <small>{lastSaved ? `Last change ${lastSaved}. Reloading resets the demo.` : "Changes stay while this page is open. Reloading resets the demo."}</small>
        </div>
        <div className="data-row">
          <span>Last backup</span>
          <strong>{lastBackupAt ? lastBackup : "No backup exported yet"}</strong>
          <small>{reminderHint(backupReminder)}</small>
        </div>
      </div>
      <div className="data-actions">
        <Button variant="primary" onClick={exportArchive} disabled={busy !== null}>{busy === "export" ? "Preparing backup…" : "Export backup"}</Button>
        <label className={`button photo-upload file-button${busy !== null ? " is-busy" : ""}`}>Import backup<input type="file" accept=".json,application/json" disabled={busy !== null} onChange={event => { const file = event.target.files?.[0]; event.currentTarget.value = ""; void onImportFile(file); }}/></label>
      </div>
      <p className="field-hint">Export saves a JSON file on your device. Import checks the file first, shows a confirmation, then replaces the titles for this visit. Files over 50 MB are rejected.</p>
      {message && <p className={`form-message is-${message.kind}`} role={message.kind === "error" ? "alert" : "status"}>{message.text}</p>}
    </section>
    <section className="panel settings-panel settings-panel-reset" data-reveal>
      <h2>Reset demo data</h2>
      <p>Reset restores the original sample titles, preferences, and theme, and removes titles you added.</p>
      <Button onClick={() => setResetOpen(true)} className="panel-button">Reset demo data</Button>
    </section>
    {pendingImport && <Dialog open onOpenChange={open => { if (!open && busy !== "import") { setPendingImport(null); setImportError(""); } }} title="Replace the current archive?">
      <p className="sheet-copy">This backup has {pendingImport.titles} {pendingImport.titles === 1 ? "title" : "titles"} and {pendingImport.images} {pendingImport.images === 1 ? "image" : "images"}. Import replaces your current archive ({entries.length} {entries.length === 1 ? "title" : "titles"}).{pendingImport.sizeMB > LARGE_IMPORT_BYTES / (1024 * 1024) ? ` This backup is large (${pendingImport.sizeMB.toFixed(1)} MB), so import may take a moment.` : ""}</p>
      {importError && <p className="form-message is-error" role="alert">{importError}</p>}
      <div className="actions"><Button onClick={() => { setPendingImport(null); setImportError(""); }} disabled={busy === "import"}>Cancel</Button><Button variant="primary" onClick={confirmImport} disabled={busy === "import"}>{busy === "import" ? "Importing…" : "Import and replace"}</Button></div>
    </Dialog>}
    {resetOpen && <Dialog open onOpenChange={setResetOpen} title="Reset demo data?"><p className="sheet-copy">Your changes will be replaced with the original sample titles. The theme returns to Dark. Local images not used by the sample titles are removed.</p><div className="actions"><Button onClick={() => setResetOpen(false)}>Cancel</Button><Button variant="primary" onClick={handleReset}>Reset demo data</Button></div></Dialog>}
  </>;
}


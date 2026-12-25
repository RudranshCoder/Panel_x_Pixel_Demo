"use client";
import Link from "next/link";
import { useState, type CSSProperties, type KeyboardEvent } from "react";
import { ArrowLeft, ArrowRight, Grid2X2, Heart, Layers, Plus, Search, SlidersHorizontal } from "lucide-react";
import { useDemoStore } from "@/lib/demo-store";
import { statusLabels, unit, type Status } from "@/types/library";
import { ArtworkScene } from "./artwork";
import { changeEntry, EmptyState, MediaGrid, ProgressDialog, StatusBadge } from "./media";
import { Counter, ProgressDial, Rail, WordSwap } from "./anime-motion";
import { ManualAddDialog } from "./manual-add";
import { Button } from "./ui";

/* Neutral cloth covers for the standing spines. Quiet greys, each with light foil ink. */
const spineStyles = [
  { bg: "#34343a", ink: "#ecebe7" },
  { bg: "#45403c", ink: "#f2eee8" },
  { bg: "#2f3639", ink: "#e7ebec" },
  { bg: "#3d3f38", ink: "#edece6" },
  { bg: "#55504a", ink: "#f4f0ea" },
  { bg: "#3b3740", ink: "#eeebf2" },
  { bg: "#2a2b2f", ink: "#e9e8e5" },
  { bg: "#8a847a", ink: "#1f1d1a" },
];
/* Slight height and width changes keep the row from reading like a chart. */
const bookHeights = [1, 1.04, 0.96, 1.02, 0.98, 1.05, 0.95, 1];
const bookWidths = [1, 0.88, 1.1, 0.94, 1.06, 0.9, 1, 1.08];

export function ManhwaLibrary() {
  const { entries } = useDemoStore();
  const [index, setIndex] = useState(0);
  const [progressOpen, setProgressOpen] = useState(false);
  const [grid, setGrid] = useState(false);
  const [filters, setFilters] = useState(false);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<Status | "all">("all");
  const [favoriteOnly, setFavoriteOnly] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const items = entries.filter(entry => entry.type === "manhwa" && entry.title.toLowerCase().includes(query.toLowerCase()) && (status === "all" || entry.status === status) && (!favoriteOnly || entry.favorite));
  const count = items.length;
  const activeIndex = count ? index % count : 0;
  const current = items[activeIndex];
  const percent = current?.total ? Math.max(0, Math.min(1, current.progress / current.total)) : 0;

  function move(direction: number) {
    if (!count) return;
    setIndex((activeIndex + direction + count) % count);
  }

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === "ArrowLeft") { event.preventDefault(); move(-1); }
    else if (event.key === "ArrowRight") { event.preventDefault(); move(1); }
    else if (event.key === "Home") { event.preventDefault(); setIndex(0); }
    else if (event.key === "End") { event.preventDefault(); setIndex(count - 1); }
  }

  return <>
    <header className="page-head" data-reveal>
      <div><p className="eyebrow"><i/>Manhwa — Korean comics</p><h1 className="display">Manhwa library</h1></div>
      <div className="head-side"><p className="lede">Every book steps off the shelf</p><div className="actions"><Button onClick={() => setGrid(!grid)}>{grid ? <><Layers size={16}/> Shelf view</> : <><Grid2X2 size={16}/> Grid view</>}</Button><Button onClick={() => setFilters(!filters)} aria-expanded={filters}><SlidersHorizontal size={16}/> Filters</Button><Button variant="primary" onClick={() => setManualOpen(true)}><Plus size={16}/> Add title</Button></div></div>
    </header>
    {notice && <p className="notice" role="status">{notice}</p>}
    {filters && <div className="toolbar" data-reveal>
      <label className="search-input"><Search size={16}/><input placeholder="Search manhwa" value={query} onChange={event => { setQuery(event.target.value); setIndex(0); }}/></label>
      <select aria-label="Filter by status" value={status} onChange={event => { setStatus(event.target.value as Status | "all"); setIndex(0); }}><option value="all">All statuses</option>{Object.entries(statusLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
      <button type="button" className={`chip ${favoriteOnly ? "is-selected" : ""}`} aria-pressed={favoriteOnly} onClick={() => { setFavoriteOnly(!favoriteOnly); setIndex(0); }}><Heart size={16} fill={favoriteOnly ? "currentColor" : "none"}/> Favorites</button>
    </div>}
    {!current ? <EmptyState title="No manhwa found"><p>Adjust your filters, or use Add title to add one to your collection.</p></EmptyState> :
      grid ? <MediaGrid entries={items}/> :
      <>
        <section className="webtoon-room" data-reveal aria-label="Manhwa shelf" tabIndex={0} onKeyDown={onKeyDown}>
          <div className="webtoon-top">
            <span className="webtoon-pill webtoon-pill-title"><Layers size={16} strokeWidth={1.5}/> Manhwa shelf</span>
            <div className="webtoon-nav">
              <button type="button" className="webtoon-pill" aria-label="Previous manhwa title" onClick={() => move(-1)}><ArrowLeft size={16}/></button>
              <span className="webtoon-count" aria-live="polite">{activeIndex + 1} / {count}</span>
              <button type="button" className="webtoon-pill" aria-label="Next manhwa title" onClick={() => move(1)}><ArrowRight size={16}/></button>
            </div>
          </div>
          <div className="webtoon-wall">
            <div className="webtoon-books">
              {items.map((entry, itemIndex) => {
                const offset = itemIndex - activeIndex;
                const distance = Math.abs(offset);
                const depth = Math.min(distance, 3);
                const open = offset === 0;
                const lean = offset === 0 ? 0 : Math.sign(offset) * (distance === 1 ? 1.8 : 0.8);
                const spine = spineStyles[itemIndex % spineStyles.length];
                const style = {
                  "--hs": bookHeights[itemIndex % bookHeights.length],
                  "--bw": bookWidths[itemIndex % bookWidths.length],
                  "--spine": spine.bg,
                  "--spine-ink": spine.ink,
                  "--dim": 1 - depth * 0.05,
                  "--lean": `${lean}deg`,
                  zIndex: open ? 30 : 12 - depth,
                } as CSSProperties;
                return <button
                  key={entry.id}
                  type="button"
                  tabIndex={open ? 0 : -1}
                  aria-label={open ? `${entry.title}, current title` : `Show ${entry.title}`}
                  aria-pressed={open}
                  className={`webtoon-book${open ? " is-active" : ""}`}
                  style={style}
                  onClick={() => { if (!open) setIndex(itemIndex); }}
                >
                  <span className="webtoon-book-spine" aria-hidden="true">
                    <i/>
                    <strong>{entry.title}</strong>
                    <em>{String(itemIndex + 1).padStart(2, "0")}</em>
                  </span>
                  <span className="webtoon-book-face" aria-hidden="true">
                    <ArtworkScene art={entry.art} entryId={entry.id} poster cover={entry.cover} eager={open}/>
                    <span className="webtoon-book-copy">
                      <small>Manhwa — {entry.year}</small>
                      <strong>{entry.title}</strong>
                    </span>
                  </span>
                </button>;
              })}
            </div>
            <span className="webtoon-ledge" aria-hidden="true"/>
          </div>
        </section>
        <div className="webtoon-record" data-reveal>
          <div className="webtoon-record-main">
            <span className="mono webtoon-kicker" key={`kicker-${current.id}`}>Manhwa — {current.year} — {current.format}</span>
            <h3><WordSwap key={current.id} text={current.title}/></h3>
            <div className="webtoon-record-meta" key={`meta-${current.id}`}><StatusBadge status={current.status}/><span className="mono"><Counter key={`p-${current.id}`} value={current.progress}/> / {current.total} {unit(current.type)}</span></div>
            <Rail value={percent}/>
          </div>
          <div className="webtoon-record-actions">
            <ProgressDial value={percent} size={38} label={`Update progress for ${current.title}`} onClick={() => setProgressOpen(true)}/>
            <button type="button" className="webtoon-fav" aria-label={current.favorite ? "Remove from favorites" : "Add to favorites"} aria-pressed={current.favorite} onClick={() => changeEntry(current.id, { favorite: !current.favorite })}><Heart size={16} fill={current.favorite ? "currentColor" : "none"}/></button>
            <Link className="webtoon-open" href={`/title/${current.id}`}>Open file <ArrowRight size={16}/></Link>
          </div>
        </div>
      </>}
    {progressOpen && current && <ProgressDialog entry={current} open onOpenChange={setProgressOpen}/>}
    {manualOpen && <ManualAddDialog initialType="manhwa" onOpenChange={setManualOpen} onAdded={(title, saved, error) => setNotice(saved ? `${title} added to your archive` : `${title} added in this tab only. ${error ?? "Save failed."}`)}/>}
  </>;
}

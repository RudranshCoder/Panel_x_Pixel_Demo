"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import { ArrowUpRight, Heart, Minus, Plus, Star } from "lucide-react";
import type { Entry, Status } from "@/types/library";
import { progressActionLabel, statusLabels, unit } from "@/types/library";
import { changeEntry, useDemoStore } from "@/lib/demo-store";
import { planTransition, statusForProgress } from "@/lib/status-rules";
import { ArtworkScene } from "./artwork";
import { Counter, ProgressDial, Rail, useStagger } from "./anime-motion";
import { Button, Dialog } from "./ui";

export { changeEntry };

export function StatusBadge({ status }: { status: Status }) {
  return <span className={`status status-${status}`}><i/>{statusLabels[status]}</span>;
}

export function MediaCard({ entry, index = 0 }: { entry: Entry; index?: number }) {
  const [progressOpen, setProgressOpen] = useState(false);
  const percent = entry.total ? Math.max(0, Math.min(1, entry.progress / entry.total)) : 0;
  return <article className="card" data-stagger>
    <div className="card-frame">
      <Link href={`/title/${entry.id}`} className="card-poster" aria-label={`View ${entry.title}`}>
        <ArtworkScene art={entry.art} entryId={entry.id} poster cover={entry.cover} printSize="small"/>
        <span className="card-num">{index + 1}</span>
        <span className="card-open" aria-hidden="true"><ArrowUpRight size={16} strokeWidth={1.5}/></span>
      </Link>
      <button className={`card-fav ${entry.favorite ? "is-on" : ""}`} aria-label={`${entry.favorite ? "Remove from" : "Add to"} favorites`} aria-pressed={entry.favorite} onClick={() => changeEntry(entry.id, { favorite: !entry.favorite })}><Heart size={16} strokeWidth={1.5} fill={entry.favorite ? "currentColor" : "none"}/></button>
    </div>
    <div className="card-meta"><span>{entry.type} — {entry.year}</span>{entry.score !== null && <span className="card-score"><Star size={16} strokeWidth={1.5} fill="currentColor"/> {entry.score}</span>}</div>
    <Link className="card-title" href={`/title/${entry.id}`}>{entry.title}</Link>
    <div className="card-foot">
      <StatusBadge status={entry.status}/>
      <span className="card-count"><Counter value={entry.progress}/> / {entry.total} {unit(entry.type)}</span>
      <ProgressDial value={percent} size={34} label={`Update progress for ${entry.title}`} onClick={() => setProgressOpen(true)}/>
    </div>
    <div className="card-bar"><Rail value={percent}/></div>
    {progressOpen && <ProgressDialog entry={entry} open onOpenChange={setProgressOpen}/>}
  </article>;
}

export function MediaGrid({ entries, className }: { entries: Entry[]; className?: string }) {
  const gridRef = useRef<HTMLDivElement>(null);
  useStagger(gridRef, entries.map(entry => entry.id).join("|"));
  return <div className={`grid ${className ?? ""}`} ref={gridRef}>{entries.map((entry, index) => <MediaCard key={entry.id} entry={entry} index={index}/>)}</div>;
}

export function ProgressDialog({ entry, open, onOpenChange }: { entry: Entry; open: boolean; onOpenChange: (open: boolean) => void }) {
  const [value, setValue] = useState(entry.progress);
  const [error, setError] = useState("");
  const { storage } = useDemoStore();
  const clamped = Math.max(0, Math.min(entry.total, Math.trunc(Number.isFinite(value) ? value : entry.progress)));
  const percent = entry.total ? clamped / entry.total : 0;
  const nextStatus = statusForProgress(entry, clamped, entry.total);
  return <Dialog open={open} onOpenChange={onOpenChange} title="Update progress">
    <p className="sheet-copy">{entry.title}</p>
    <form onSubmit={event => {
      event.preventDefault();
      setError("");
      const plan = planTransition(entry, { status: nextStatus, progress: clamped, total: entry.total });
      if (!plan.ok) { setError(plan.error); return; }
      const result = changeEntry(entry.id, { progress: plan.progress, status: plan.status });
      if (!result.ok) { setError(result.error); return; }
      if (!result.save.ok) {
        onOpenChange(false);
        return;
      }
      onOpenChange(false);
    }}>
      <label className="field-label" htmlFor="progress">{progressActionLabel(entry.type)}</label>
      <div className="stepper"><Button type="button" aria-label="Decrease progress" onClick={() => { setValue(v => Math.max(0, (Number.isFinite(v) ? v : 0) - 1)); setError(""); }}><Minus size={16}/></Button>
        <input id="progress" type="number" min={0} max={entry.total} step={1} required autoFocus value={value} onChange={event => { setValue(Number(event.target.value)); setError(""); }}/>
        <Button type="button" aria-label="Increase progress" onClick={() => { setValue(v => Math.min(entry.total, (Number.isFinite(v) ? v : 0) + 1)); setError(""); }}><Plus size={16}/></Button></div>
      <div className="sheet-progress"><Rail value={percent}/><p><strong><Counter value={clamped}/></strong> of {entry.total} {unit(entry.type)}</p></div>
      {error && <p className="form-message is-error" role="alert">{error}</p>}
      {storage.status !== "saved" && storage.status !== "corrupt" && !error && <p className="form-message is-error" role="status">{storage.message}</p>}
      <Button variant="primary" type="submit" className="sheet-submit">Save progress</Button>
    </form>
  </Dialog>;
}

export function EmptyState({ title, children }: { title: string; children: React.ReactNode }) {
  return <div className="empty"><h3>{title}</h3><div>{children}</div></div>;
}

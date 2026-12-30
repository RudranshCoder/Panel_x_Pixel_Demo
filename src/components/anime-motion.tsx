"use client";
import { useEffect, useRef, useState, type RefObject } from "react";
import { animate, cubicBezier } from "animejs";
import { Plus } from "lucide-react";
import { useDemoStore } from "@/lib/demo-store";

const EASE_OUT = cubicBezier(0.22, 1, 0.36, 1);

/* Hidden tabs pause animation frames; skip straight to the final state so nothing waits at opacity 0. */
function isHidden() {
  return typeof document !== "undefined" && document.hidden;
}

function formatNumber(value: number, decimals: number, pad: number) {
  return decimals ? value.toFixed(decimals) : String(Math.round(value)).padStart(pad, "0");
}

function useMedia(query: string) {
  const [match, setMatch] = useState(false);
  useEffect(() => {
    const list = window.matchMedia(query);
    const sync = () => setMatch(list.matches);
    sync();
    list.addEventListener("change", sync);
    return () => list.removeEventListener("change", sync);
  }, [query]);
  return match;
}

export function useReduced() {
  const { reduceMotion } = useDemoStore();
  const system = useMedia("(prefers-reduced-motion: reduce)");
  return reduceMotion || system;
}

export function useStagger(scope: RefObject<HTMLElement | null>, key: unknown, selector = "[data-stagger]", onlyNew = false) {
  const reduced = useReduced();
  const first = useRef(true);
  const seen = useRef<Set<string> | null>(null);
  useEffect(() => {
    const root = scope.current;
    if (!root) { first.current = true; seen.current = null; return; }
    const all = Array.from(root.querySelectorAll<HTMLElement>(selector));
    const idOf = (element: HTMLElement) => element.dataset.staggerId ?? "";
    const previous = seen.current;
    seen.current = new Set(all.map(idOf));
    if (first.current) { first.current = false; return; }
    const elements = onlyNew && previous ? all.filter(element => !previous.has(idOf(element))) : all;
    if (reduced || isHidden() || !elements.length) return;
    const animations = elements.map(element => element.animate(
      [{ opacity: 0 }, { opacity: 1 }],
      { duration: 150, easing: "ease-out" },
    ));
    return () => animations.forEach(animation => animation.cancel());
  }, [scope, key, reduced, selector, onlyNew]);
}

export function Counter({ value, decimals = 0, pad = 0, className }: { value: number; decimals?: number; pad?: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const shown = useRef(value);
  const [initial] = useState(() => formatNumber(value, decimals, pad));
  const reduced = useReduced();
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const from = shown.current;
    const write = (next: number) => { shown.current = next; element.textContent = formatNumber(next, decimals, pad); };
    if (reduced || isHidden() || from === value) { shown.current = value; element.textContent = formatNumber(value, decimals, pad); return; }
    write(from);
    const state = { value: from };
    const duration = 240;
    const animation = animate(state, {
      value, duration, ease: EASE_OUT,
      onUpdate: () => write(state.value),
      onComplete: () => { shown.current = value; element.textContent = formatNumber(value, decimals, pad); },
    });
    const fallback = window.setTimeout(() => { shown.current = value; element.textContent = formatNumber(value, decimals, pad); }, duration + 350);
    return () => { window.clearTimeout(fallback); animation.pause(); };
  }, [value, decimals, pad, reduced]);
  return <span ref={ref} className={className}>{initial}</span>;
}

export function WordSwap({ text, className }: { text: string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const reduced = useReduced();
  useEffect(() => {
    const element = ref.current;
    if (!element || reduced || isHidden()) return;
    const animation = element.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, easing: "ease-out" });
    return () => animation.cancel();
  }, [text, reduced]);
  return <span ref={ref} className={className}>{text}</span>;
}

export function Rail({ value, className }: { value: number; className?: string }) {
  const target = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  const ref = useRef<HTMLSpanElement>(null);
  const prev = useRef(target);
  const reduced = useReduced();
  useEffect(() => {
    const element = ref.current;
    const from = prev.current;
    prev.current = target;
    if (!element || reduced || isHidden() || from === target) return;
    const animation = element.animate(
      [{ transform: `scaleX(${from})` }, { transform: `scaleX(${target})` }],
      { duration: 240, easing: "cubic-bezier(.22, 1, .36, 1)" },
    );
    return () => animation.cancel();
  }, [target, reduced]);
  return <span className={`bar ${className ?? ""}`} aria-hidden="true"><span ref={ref} className="bar-fill" style={{ width: "100%", transform: `scaleX(${target})`, transformOrigin: "left center" }}/></span>;
}

export function Ring({ value, size = 96, stroke = 6, label, children, className }: { value: number; size?: number; stroke?: number; label: string; children?: React.ReactNode; className?: string }) {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  const circle = useRef<SVGCircleElement>(null);
  const prev = useRef(clamped);
  const reduced = useReduced();
  const radius = (size - stroke) / 2 - 1;
  const circumference = 2 * Math.PI * radius;
  const center = size / 2;
  useEffect(() => {
    const element = circle.current;
    if (!element) return;
    const targetOffset = circumference * (1 - clamped);
    const fromOffset = circumference * (1 - prev.current);
    prev.current = clamped;
    if (reduced || isHidden()) { element.setAttribute("stroke-dashoffset", String(targetOffset)); return; }
    element.setAttribute("stroke-dashoffset", String(fromOffset));
    const state = { offset: fromOffset };
    const animation = animate(state, {
      offset: targetOffset, duration: 300, ease: EASE_OUT,
      onUpdate: () => element.setAttribute("stroke-dashoffset", String(state.offset)),
      onComplete: () => element.setAttribute("stroke-dashoffset", String(targetOffset)),
    });
    const fallback = window.setTimeout(() => element.setAttribute("stroke-dashoffset", String(targetOffset)), 650);
    return () => { window.clearTimeout(fallback); animation.pause(); element.setAttribute("stroke-dashoffset", String(targetOffset)); };
  }, [clamped, circumference, reduced]);
  return <div className={`progress-ring ${className ?? ""}`} style={{ width: size, height: size }}>
    <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label}>
      <circle className="ring-track" cx={center} cy={center} r={radius} strokeWidth={stroke}/>
      <circle ref={circle} className="ring-arc" cx={center} cy={center} r={radius} strokeWidth={stroke} strokeDasharray={circumference} strokeDashoffset={circumference * (1 - clamped)}/>
    </svg>
    <div className="ring-label" aria-hidden="true">{children}</div>
  </div>;
}

export function DonutChart({ segments, total, label, children }: { segments: { label: string; value: number; color: string }[]; total: number; label: string; children?: React.ReactNode }) {
  const size = 220, stroke = 26, center = size / 2, radius = (size - stroke) / 2 - 2;
  const circumference = 2 * Math.PI * radius;
  let cursor = 0;
  const arcs = segments.map(segment => { const start = cursor; cursor += segment.value; return { ...segment, start }; });
  return <div className="donut" style={{ width: size, height: size }}>
    <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${label}: ${segments.map(segment => `${segment.label} ${segment.value}`).join(", ")}`}>
      <circle cx={center} cy={center} r={radius} fill="none" stroke="#2c2621" strokeWidth={stroke}/>
      {total > 0 && arcs.filter(arc => arc.value > 0).map(arc => {
        const length = (arc.value / total) * circumference;
        const visible = Math.max(0.5, length - 4);
        const angle = -90 + (arc.start / total) * 360;
        return <circle key={arc.label} className="donut-arc" cx={center} cy={center} r={radius} fill="none" style={{ stroke: arc.color }} strokeWidth={stroke}
          strokeDasharray={`${visible} ${circumference - visible}`} strokeDashoffset={0}
          transform={`rotate(${angle} ${center} ${center})`}/>;
      })}
    </svg>
    <div className="donut-center" aria-hidden="true">{children}</div>
  </div>;
}

export function ProgressDial({ value, size = 34, label, onClick }: { value: number; size?: number; label: string; onClick: () => void }) {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  const circle = useRef<SVGCircleElement>(null);
  const prev = useRef(clamped);
  const reduced = useReduced();
  const stroke = 2.5;
  const radius = (size - stroke) / 2 - 1.5;
  const circumference = 2 * Math.PI * radius;
  const center = size / 2;
  useEffect(() => {
    const element = circle.current;
    if (!element) return;
    const targetOffset = circumference * (1 - clamped);
    const fromOffset = circumference * (1 - prev.current);
    prev.current = clamped;
    if (reduced || isHidden()) { element.setAttribute("stroke-dashoffset", String(targetOffset)); return; }
    element.setAttribute("stroke-dashoffset", String(fromOffset));
    const state = { offset: fromOffset };
    const animation = animate(state, {
      offset: targetOffset, duration: 240, ease: EASE_OUT,
      onUpdate: () => element.setAttribute("stroke-dashoffset", String(state.offset)),
      onComplete: () => element.setAttribute("stroke-dashoffset", String(targetOffset)),
    });
    const fallback = window.setTimeout(() => element.setAttribute("stroke-dashoffset", String(targetOffset)), 590);
    return () => { window.clearTimeout(fallback); animation.pause(); element.setAttribute("stroke-dashoffset", String(targetOffset)); };
  }, [clamped, circumference, reduced]);
  return <button type="button" className="dial" style={{ width: size, height: size }} aria-label={label} title="Update progress" onClick={onClick}>
    <svg className="dial-ring" viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
      <circle className="dial-track" cx={center} cy={center} r={radius} strokeWidth={stroke}/>
      <circle ref={circle} className="dial-arc" cx={center} cy={center} r={radius} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={circumference} strokeDashoffset={circumference * (1 - clamped)}/>
    </svg>
    <Plus size={16} strokeWidth={1.5} className="dial-plus" aria-hidden="true"/>
  </button>;
}


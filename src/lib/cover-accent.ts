"use client";

import { useEffect, useRef } from "react";
import type { Artwork, ArtworkRef } from "@/types/library";
import { useArtworkUrl } from "@/components/artwork";
import { coverChoiceSrc } from "@/data/covers";

function rgbToHsl(r: number, g: number, b: number) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r: h = (g - b) / d + (g < b ? 6 : 0); break;
      case g: h = (b - r) / d + 2; break;
      default: h = (r - g) / d + 4; break;
    }
    h /= 6;
  }
  return { h, s, l };
}

function hslToRgb(h: number, s: number, l: number) {
  let r: number, g: number, b: number;
  if (s === 0) {
    r = g = b = l;
  } else {
    const hue2rgb = (p: number, q: number, t: number) => {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    r = hue2rgb(p, q, h + 1 / 3);
    g = hue2rgb(p, q, h);
    b = hue2rgb(p, q, h - 1 / 3);
  }
  return { r: Math.round(r * 255), g: Math.round(g * 255), b: Math.round(b * 255) };
}

async function extractAccent(src: string): Promise<{ r: number; g: number; b: number } | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => {
      try {
        const size = 64;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const context = canvas.getContext("2d");
        if (!context) return resolve(null);
        context.drawImage(image, 0, 0, size, size);
        const { data } = context.getImageData(0, 0, size, size);

        const buckets = new Map<number, { r: number; g: number; b: number; weight: number }>();
        for (let i = 0; i < data.length; i += 4) {
          const alpha = data[i + 3];
          if (alpha < 128) continue;
          const r = data[i], g = data[i + 1], b = data[i + 2];
          const { h, s, l } = rgbToHsl(r, g, b);
          if (s < 0.12 || l < 0.12 || l > 0.9) continue;
          const bucket = Math.round(h * 12) % 12;
          const weight = s * (1 - Math.abs(l - 0.5));
          const current = buckets.get(bucket) ?? { r: 0, g: 0, b: 0, weight: 0 };
          current.r += r * weight;
          current.g += g * weight;
          current.b += b * weight;
          current.weight += weight;
          buckets.set(bucket, current);
        }

        let best: { r: number; g: number; b: number; weight: number } | null = null;
        for (const value of buckets.values()) {
          if (!best || value.weight > best.weight) best = value;
        }
        if (!best || best.weight === 0) return resolve(null);
        resolve({
          r: Math.round(best.r / best.weight),
          g: Math.round(best.g / best.weight),
          b: Math.round(best.b / best.weight),
        });
      } catch {
        resolve(null);
      }
    };
    image.onerror = () => resolve(null);
    image.src = src;
  });
}

function applyAccent(color: { r: number; g: number; b: number }) {
  const root = document.documentElement;
  const theme = root.dataset.theme === "light" ? "light" : "dark";
  const { h, s } = rgbToHsl(color.r, color.g, color.b);
  const lightness = theme === "light" ? 0.42 : 0.66;
  const saturation = Math.max(0.45, Math.min(0.75, s));
  const accent = hslToRgb(h, saturation, lightness);
  const soft = hslToRgb(h, saturation * 0.9, Math.min(0.86, lightness + 0.14));
  root.style.setProperty("--accent-rgb", `${accent.r} ${accent.g} ${accent.b}`);
  root.style.setProperty("--accent-soft-rgb", `${soft.r} ${soft.g} ${soft.b}`);
}

export function useCoverAccent(cover?: ArtworkRef | null, art?: Artwork) {
  const { src } = useArtworkUrl(cover);
  const fallbackSrc = !cover && art ? coverChoiceSrc(art) : null;
  const imageSrc = src ?? fallbackSrc;
  const proxiedSrc = imageSrc?.startsWith("http")
    ? `/api/cover?url=${encodeURIComponent(imageSrc)}`
    : imageSrc;

  const accentRef = useRef<{ r: number; g: number; b: number } | null>(null);

  useEffect(() => {
    if (!proxiedSrc) return;
    let cancelled = false;

    extractAccent(proxiedSrc).then((color) => {
      if (cancelled || !color) return;
      accentRef.current = color;
      applyAccent(color);
    });

    const observer = new MutationObserver(() => {
      if (accentRef.current) applyAccent(accentRef.current);
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

    return () => {
      cancelled = true;
      observer.disconnect();
      document.documentElement.style.removeProperty("--accent-rgb");
      document.documentElement.style.removeProperty("--accent-soft-rgb");
    };
  }, [proxiedSrc]);
}
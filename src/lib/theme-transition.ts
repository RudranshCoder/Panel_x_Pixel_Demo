"use client";

import { getStoreState, updateDemo } from "@/lib/demo-store";
import { THEME_KEY, type ThemePreference } from "@/lib/demo-store";

let isTransitioning = false;

export function resolveTheme(preference: ThemePreference): "light" | "dark" {
  if (preference === "system") {
    return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
  }
  return preference;
}

export async function switchTheme(preference: ThemePreference, origin?: HTMLElement | null) {
  if (isTransitioning) return;
  isTransitioning = true;

  let reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  try {
    reducedMotion = reducedMotion || getStoreState().reduceMotion;
  } catch {
    // The store may not be ready during early navigation.
  }
  const supportsViewTransitions = typeof document.startViewTransition === "function";
  const currentTheme = document.documentElement.dataset.theme;
  const nextResolved = resolveTheme(preference);
  const sameVisualTheme = currentTheme === nextResolved;

  const apply = () => {
    const result = updateDemo((state) => ({ ...state, theme: preference }));
    if (!result.ok) {
      try {
        window.localStorage.setItem(THEME_KEY, preference);
      } catch {
        // Storage can be blocked.
      }
    }
    document.documentElement.dataset.theme = resolveTheme(preference);
  };

  if (sameVisualTheme) {
    apply();
    isTransitioning = false;
    return;
  }

  if (!origin || !supportsViewTransitions || reducedMotion) {
    apply();
    isTransitioning = false;
    return;
  }

  try {
    const transition = document.startViewTransition(() => {
      apply();
    });

    await transition.ready;

    const rect = origin.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const maxRadius = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y),
    );

    document.documentElement.animate(
      {
        clipPath: [
          `circle(0px at ${x}px ${y}px)`,
          `circle(${maxRadius}px at ${x}px ${y}px)`,
        ],
      },
      {
        duration: 650,
        easing: "cubic-bezier(0.22, 1, 0.36, 1)",
        pseudoElement: "::view-transition-new(root)",
      },
    );

    await transition.finished;
  } catch {
    apply();
  } finally {
    isTransitioning = false;
  }
}
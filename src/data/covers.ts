import type { Artwork } from "@/types/library";

export type CoverChoice = { id: Artwork; label: string; src: string };

/** Built-in cover styles for titles that have no cover image yet. */
export const coverChoices: CoverChoice[] = [
  { id: "sunset", label: "Sunset", src: "/art/covers/sunset.jpg" },
  { id: "winter", label: "Winter", src: "/art/covers/winter.jpg" },
  { id: "city", label: "City", src: "/art/covers/city.jpg" },
  { id: "forest", label: "Forest", src: "/art/covers/forest.jpg" },
  { id: "moon", label: "Moon", src: "/art/covers/moon.jpg" },
  { id: "sea", label: "Sea", src: "/art/covers/sea.jpg" },
];

export function coverChoiceSrc(art: Artwork) {
  return coverChoices.find(choice => choice.id === art)?.src ?? "/art/covers/forest.jpg";
}

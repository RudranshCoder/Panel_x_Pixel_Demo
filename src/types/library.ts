export type MediaType = "anime" | "manga" | "manhwa" | "manhua";
export type Status = "planned" | "in_progress" | "completed" | "on_hold" | "dropped";
export type Artwork = "sunset" | "winter" | "city" | "forest" | "moon" | "sea";

export type Preferences = { compact: boolean; reduceMotion: boolean };

export type ArtworkRef =
  | { kind: "remote"; url: string }
  | { kind: "local"; assetId: string };

export interface Entry {
  id: string;
  title: string;
  type: MediaType;
  status: Status;
  progress: number;
  total: number;
  seasons?: number;
  volumes?: number;
  cover?: ArtworkRef | null;
  panel?: ArtworkRef | null;
  score: number | null;
  favorite: boolean;
  year: number;
  format: string;
  genres: string[];
  synopsis: string;
  notes?: string;
  updatedAt?: string;
  art: Artwork;
}
export type ActivityKind = "progress" | "status" | "completed" | "added";
export interface ActivityUndo {
  progress: number;
  status: Status;
}
export interface ActivityItem {
  id: string;
  entryId: string;
  title: string;
  type: MediaType;
  kind: ActivityKind;
  detail: string;
  at: string;
  undo?: ActivityUndo;
}

export const mediaTypeList: MediaType[] = ["anime", "manga", "manhwa", "manhua"];
export const artworkList: Artwork[] = ["sunset", "winter", "city", "forest", "moon", "sea"];
export const statusList: Status[] = ["planned", "in_progress", "completed", "on_hold", "dropped"];
export const activityKindList: ActivityKind[] = ["progress", "status", "completed", "added"];

export const statusLabels: Record<Status, string> = {
  planned: "Planned", in_progress: "In progress", completed: "Completed", on_hold: "On hold", dropped: "Dropped",
};
export function isMediaType(value: unknown): value is MediaType { return typeof value === "string" && (mediaTypeList as string[]).includes(value); }
export function isStatus(value: unknown): value is Status { return typeof value === "string" && (statusList as string[]).includes(value); }
export function isArtwork(value: unknown): value is Artwork { return typeof value === "string" && (artworkList as string[]).includes(value); }
export function unit(type: MediaType) { return type === "anime" ? "episodes" : "chapters"; }
export function unitSingular(type: MediaType) { return type === "anime" ? "episode" : "chapter"; }
export function totalLabel(type: MediaType) { return type === "anime" ? "Total episodes" : "Total chapters"; }
export function progressLabel(type: MediaType) { return type === "anime" ? "Episodes completed" : "Chapters completed"; }
export function progressActionLabel(type: MediaType) { return type === "anime" ? "Episodes watched" : "Chapters read"; }
export function countLabel(type: MediaType) { return type === "anime" ? "Seasons" : "Volumes"; }

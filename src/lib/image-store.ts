import type { ArtworkRef, Entry } from "@/types/library";

export const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/avif"] as const;
export const MAX_IMAGE_BYTES = 2_000_000;
export const MAX_UPLOAD_EDGE = 2000;
export const RESIZED_IMAGE_TYPE = "image/jpeg";
export const IMAGE_DB_NAME = "panel-pixel-assets";
export const IMAGE_STORE_NAME = "assets";
const IMAGE_DB_VERSION = 1;

export type StoredImage = {
  id: string;
  blob: Blob;
  type: string;
  name: string;
  createdAt: string;
};

type FileLike = { type: string; size: number; name?: string };

export type ImageValidation = { ok: true } | { ok: false; error: string };

export function validateImageFile(file: FileLike): ImageValidation {
  const type = (file.type || "").toLowerCase();
  const name = file.name ?? "";
  if (type === "image/svg+xml" || /\.svg$/i.test(name)) {
    return { ok: false, error: "SVG images are not allowed. Use JPEG, PNG, WebP or AVIF." };
  }
  if (!(ALLOWED_IMAGE_TYPES as readonly string[]).includes(type)) {
    return { ok: false, error: "Choose a JPEG, PNG, WebP or AVIF image." };
  }
  if (!Number.isFinite(file.size) || file.size <= 0) return { ok: false, error: "The image file is empty." };
  if (file.size > MAX_IMAGE_BYTES) return { ok: false, error: "Image is too large. Use an image under 2 MB." };
  return { ok: true };
}

function isAvailable(): boolean {
  return typeof indexedDB !== "undefined";
}

let dbPromise: Promise<IDBDatabase> | null = null;
const imageCache = new Map<string, Promise<StoredImage | null>>();

function openDatabase(): Promise<IDBDatabase> {
  if (!isAvailable()) return Promise.reject(new Error("Image storage is not available in this browser."));
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      let request: IDBOpenDBRequest;
      try { request = indexedDB.open(IMAGE_DB_NAME, IMAGE_DB_VERSION); } catch {
        reject(new Error("Image storage is blocked in this browser."));
        return;
      }
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(IMAGE_STORE_NAME)) db.createObjectStore(IMAGE_STORE_NAME, { keyPath: "id" });
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => { db.close(); dbPromise = null; };
        resolve(db);
      };
      request.onerror = () => reject(new Error("Could not open image storage."));
      request.onblocked = () => reject(new Error("Image storage is blocked by another tab."));
    });
    dbPromise.catch(() => { dbPromise = null; });
  }
  return dbPromise;
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Image storage request failed."));
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("Image storage write failed."));
    tx.onabort = () => reject(tx.error ?? new Error("Image storage write was cancelled."));
  });
}

function newId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** Gives the pixel size after fitting an image inside a square of `maxEdge`. */
export function scaledDimensions(width: number, height: number, maxEdge = MAX_UPLOAD_EDGE): { width: number; height: number; resized: boolean } {
  const longest = Math.max(width, height);
  if (!Number.isFinite(longest) || longest <= maxEdge) return { width, height, resized: false };
  const scale = maxEdge / longest;
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)), resized: true };
}

function canvasToBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise(resolve => canvas.toBlob(resolve, RESIZED_IMAGE_TYPE, quality));
}

/** Scales images over 2000 px down before they are stored. Smaller images keep their bytes. */
async function fitImageBlob(blob: Blob): Promise<Blob> {
  if (typeof createImageBitmap !== "function" || typeof document === "undefined") return blob;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(blob);
  } catch {
    throw new Error("Could not read this image. Choose a valid JPEG, PNG, WebP or AVIF file.");
  }
  try {
    const size = scaledDimensions(bitmap.width, bitmap.height, MAX_UPLOAD_EDGE);
    if (!size.resized) return blob;
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext("2d");
    if (!context) return blob;
    context.fillStyle = "#151312";
    context.fillRect(0, 0, size.width, size.height);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, 0, 0, size.width, size.height);
    let quality = 0.86;
    let output = await canvasToBlob(canvas, quality);
    while (output && output.size > MAX_IMAGE_BYTES && quality > 0.6) {
      quality -= 0.1;
      output = await canvasToBlob(canvas, quality);
    }
    return output ?? blob;
  } finally {
    bitmap.close?.();
  }
}

export async function putImageBlob(blob: Blob, name = "image"): Promise<StoredImage> {
  const check = validateImageFile({ type: blob.type, size: blob.size, name });
  if (!check.ok) throw new Error(check.error);
  const fitted = await fitImageBlob(blob);
  const record: StoredImage = { id: newId(), blob: fitted, type: fitted.type, name: name.slice(0, 200), createdAt: new Date().toISOString() };
  const db = await openDatabase();
  const tx = db.transaction(IMAGE_STORE_NAME, "readwrite");
  tx.objectStore(IMAGE_STORE_NAME).put(record);
  await transactionDone(tx);
  imageCache.set(record.id, Promise.resolve(record));
  return record;
}

export async function putImageFile(file: File): Promise<StoredImage> {
  const check = validateImageFile(file);
  if (!check.ok) throw new Error(check.error);
  return putImageBlob(file, file.name || "image");
}

export function getImage(id: string): Promise<StoredImage | null> {
  if (!id) return Promise.resolve(null);
  const cached = imageCache.get(id);
  if (cached) return cached;
  const promise = (async () => {
    if (!isAvailable()) return null;
    const db = await openDatabase();
    const tx = db.transaction(IMAGE_STORE_NAME, "readonly");
    const result = await requestResult(tx.objectStore(IMAGE_STORE_NAME).get(id));
    return (result as StoredImage | undefined) ?? null;
  })().catch(error => { imageCache.delete(id); throw error; });
  imageCache.set(id, promise);
  return promise;
}

export async function deleteImage(id: string): Promise<void> {
  imageCache.delete(id);
  if (!isAvailable()) return;
  const db = await openDatabase();
  const tx = db.transaction(IMAGE_STORE_NAME, "readwrite");
  tx.objectStore(IMAGE_STORE_NAME).delete(id);
  await transactionDone(tx);
}

export async function deleteImages(ids: string[]): Promise<void> {
  await Promise.all(ids.map(id => deleteImage(id).catch(() => undefined)));
}

export async function listImageIds(): Promise<string[]> {
  if (!isAvailable()) return [];
  const db = await openDatabase();
  const tx = db.transaction(IMAGE_STORE_NAME, "readonly");
  const keys = await requestResult(tx.objectStore(IMAGE_STORE_NAME).getAllKeys());
  return keys.map(String);
}

export function usedAssetIds(entries: Pick<Entry, "cover" | "panel">[]): Set<string> {
  const used = new Set<string>();
  for (const entry of entries) {
    for (const ref of [entry.cover, entry.panel]) {
      if (ref && ref.kind === "local") used.add(ref.assetId);
    }
  }
  return used;
}

/** Removes stored images that no entry points to. Shared images stay while at least one entry uses them. */
export async function releaseUnusedImages(entries: Pick<Entry, "cover" | "panel">[]): Promise<number> {
  if (!isAvailable()) return 0;
  const used = usedAssetIds(entries);
  let ids: string[];
  try { ids = await listImageIds(); } catch { return 0; }
  const unused = ids.filter(id => !used.has(id));
  if (!unused.length) return 0;
  const db = await openDatabase();
  const tx = db.transaction(IMAGE_STORE_NAME, "readwrite");
  const store = tx.objectStore(IMAGE_STORE_NAME);
  for (const id of unused) {
    store.delete(id);
    imageCache.delete(id);
  }
  await transactionDone(tx);
  return unused.length;
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return blob.arrayBuffer().then(buffer => {
    const bytes = new Uint8Array(buffer);
    let binary = "";
    const chunk = 0x8000;
    for (let index = 0; index < bytes.length; index += chunk) {
      binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
    }
    return `data:${blob.type || "application/octet-stream"};base64,${btoa(binary)}`;
  });
}

export function dataUrlToBlob(dataUrl: string): Blob | null {
  if (typeof dataUrl !== "string") return null;
  const match = /^data:([a-z0-9.+-]+\/[a-z0-9.+-]+);base64,([a-z0-9+/=\s]+)$/i.exec(dataUrl.trim());
  if (!match) return null;
  const type = match[1].toLowerCase();
  if (!(ALLOWED_IMAGE_TYPES as readonly string[]).includes(type)) return null;
  let binary: string;
  try { binary = atob(match[2].replace(/\s+/g, "")); } catch { return null; }
  if (!binary.length) return null;
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  if (bytes.length > MAX_IMAGE_BYTES) return null;
  return new Blob([bytes], { type });
}

/**
 * Moves old base64 covers into IndexedDB. It is all-or-nothing: when any image
 * fails, created images are removed and the original entries are returned.
 */
export async function migrateLegacyImages(entries: Entry[]): Promise<{ entries: Entry[]; moved: number; errors: string[] }> {
  const errors: string[] = [];
  const created: string[] = [];
  const next = entries.map(entry => ({ ...entry }));
  for (const entry of next) {
    for (const field of ["cover", "panel"] as const) {
      const ref: ArtworkRef | null | undefined = entry[field];
      if (!ref || ref.kind !== "remote" || !ref.url.startsWith("data:")) continue;
      const label = field === "panel" ? "panel image" : "cover image";
      const blob = dataUrlToBlob(ref.url);
      if (!blob) {
        errors.push(`${entry.title}: the old ${label} could not be read.`);
        continue;
      }
      const check = validateImageFile({ type: blob.type, size: blob.size, name: `${entry.id}-${field}` });
      if (!check.ok) {
        errors.push(`${entry.title}: ${check.error}`);
        continue;
      }
      try {
        const stored = await putImageBlob(blob, `${entry.id}-${field}`);
        created.push(stored.id);
        entry[field] = { kind: "local", assetId: stored.id };
      } catch (error) {
        errors.push(`${entry.title}: ${error instanceof Error ? error.message : "image storage failed."}`);
      }
    }
  }
  if (errors.length) {
    await deleteImages(created);
    return { entries, moved: 0, errors };
  }
  return { entries: next, moved: created.length, errors };
}

export function resetImageStoreForTests(): void {
  if (dbPromise) dbPromise.then(db => db.close()).catch(() => undefined);
  dbPromise = null;
  imageCache.clear();
}

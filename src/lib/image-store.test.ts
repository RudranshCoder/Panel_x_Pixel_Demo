import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it } from "vitest";
import {
  IMAGE_DB_NAME, MAX_IMAGE_BYTES, MAX_UPLOAD_BYTES, MAX_UPLOAD_EDGE, blobToDataUrl, dataUrlToBlob, deleteImage, getImage,
  listImageIds, putImageBlob, releaseUnusedImages, resetImageStoreForTests, scaledDimensions, usedAssetIds, validateImageFile, validateImageUpload,
} from "@/lib/image-store";
import { baseEntry } from "@/lib/test-helpers";

function pngBlob(text = "fake-png"): Blob {
  return new Blob([text], { type: "image/png" });
}

beforeEach(() => {
  resetImageStoreForTests();
  Object.assign(globalThis, { indexedDB: new IDBFactory() });
});

describe("image validation", () => {
  it("accepts supported images and rejects unsafe or large files", () => {
    expect(validateImageFile({ type: "image/png", size: 100, name: "cover.png" }).ok).toBe(true);
    expect(validateImageFile({ type: "image/jpeg", size: 100, name: "cover.jpg" }).ok).toBe(true);
    expect(validateImageFile({ type: "image/webp", size: 100, name: "cover.webp" }).ok).toBe(true);
    expect(validateImageFile({ type: "image/avif", size: 100, name: "cover.avif" }).ok).toBe(true);
    expect(validateImageFile({ type: "image/svg+xml", size: 100, name: "icon.svg" }).ok).toBe(false);
    expect(validateImageFile({ type: "image/png", size: 100, name: "weird.svg" }).ok).toBe(false);
    expect(validateImageFile({ type: "image/gif", size: 100, name: "a.gif" }).ok).toBe(false);
    expect(validateImageFile({ type: "text/plain", size: 100, name: "a.txt" }).ok).toBe(false);
    expect(validateImageFile({ type: "image/png", size: 0, name: "a.png" }).ok).toBe(false);
    expect(validateImageFile({ type: "image/png", size: MAX_IMAGE_BYTES + 1, name: "a.png" }).ok).toBe(false);
  });

  it("accepts larger source uploads up to the upload limit", () => {
    expect(validateImageUpload({ type: "image/jpeg", size: MAX_IMAGE_BYTES + 1, name: "photo.jpg" }).ok).toBe(true);
    expect(validateImageUpload({ type: "image/jpeg", size: MAX_UPLOAD_BYTES, name: "photo.jpg" }).ok).toBe(true);
    const tooLarge = validateImageUpload({ type: "image/jpeg", size: MAX_UPLOAD_BYTES + 1, name: "photo.jpg" });
    expect(tooLarge.ok).toBe(false);
    if (!tooLarge.ok) expect(tooLarge.error).toMatch(/25 MB/);
    expect(validateImageUpload({ type: "image/svg+xml", size: 100, name: "icon.svg" }).ok).toBe(false);
    expect(validateImageUpload({ type: "image/gif", size: 100, name: "a.gif" }).ok).toBe(false);
    expect(validateImageUpload({ type: "image/png", size: 0, name: "a.png" }).ok).toBe(false);
  });

  it("rejects invalid input before it reaches storage", async () => {
    await expect(putImageBlob(new Blob(["x"], { type: "image/svg+xml" }))).rejects.toThrow(/SVG/);
  });

  it("fits large images inside the upload edge and leaves small images alone", () => {
    expect(MAX_UPLOAD_EDGE).toBe(2000);
    expect(scaledDimensions(4000, 3000)).toEqual({ width: 2000, height: 1500, resized: true });
    expect(scaledDimensions(1000, 4000)).toEqual({ width: 500, height: 2000, resized: true });
    expect(scaledDimensions(3001, 3000)).toEqual({ width: 2000, height: 1999, resized: true });
    expect(scaledDimensions(2000, 1999)).toEqual({ width: 2000, height: 1999, resized: false });
    expect(scaledDimensions(800, 600)).toEqual({ width: 800, height: 600, resized: false });
  });
});

describe("image storage", () => {
  it("stores, reads, lists and deletes images", async () => {
    const stored = await putImageBlob(pngBlob("one"), "cover.png");
    expect(stored.id).toBeTruthy();
    expect(await listImageIds()).toEqual([stored.id]);
    const read = await getImage(stored.id);
    expect(await read?.blob.text()).toBe("one");
    await deleteImage(stored.id);
    expect(await getImage(stored.id)).toBeNull();
    expect(await listImageIds()).toEqual([]);
  });

  it("round-trips data URLs and rejects unsafe ones", async () => {
    const blob = pngBlob("roundtrip");
    const dataUrl = await blobToDataUrl(blob);
    expect(dataUrl.startsWith("data:image/png;base64,")).toBe(true);
    const back = dataUrlToBlob(dataUrl);
    expect(back?.type).toBe("image/png");
    expect(await back?.text()).toBe("roundtrip");
    expect(dataUrlToBlob("data:image/svg+xml;base64,PHN2Zz4=")).toBeNull();
    expect(dataUrlToBlob("data:text/html;base64,PGgxPmhpPC9oMT4=")).toBeNull();
    expect(dataUrlToBlob("not a data url")).toBeNull();
  });

  it("removes only images that no entry uses", async () => {
    const a = await putImageBlob(pngBlob("a"));
    const b = await putImageBlob(pngBlob("b"));
    const c = await putImageBlob(pngBlob("unused"));
    const entries = [
      baseEntry({ id: "one", cover: { kind: "local", assetId: a.id } }),
      baseEntry({ id: "two", cover: { kind: "local", assetId: a.id } }),
      baseEntry({ id: "three", panel: { kind: "local", assetId: b.id } }),
    ];
    expect(usedAssetIds(entries).size).toBe(2);
    expect(await releaseUnusedImages(entries)).toBe(1);
    expect(await getImage(c.id)).toBeNull();
    expect(await getImage(a.id)).not.toBeNull();
    expect(await getImage(b.id)).not.toBeNull();

    // Removing one shared entry keeps the image; removing the last one deletes it.
    expect(await releaseUnusedImages(entries.slice(1))).toBe(0);
    expect(await getImage(a.id)).not.toBeNull();
    expect(await releaseUnusedImages([entries[2]])).toBe(1);
    expect(await getImage(a.id)).toBeNull();
    expect(await getImage(b.id)).not.toBeNull();

    expect(await releaseUnusedImages([])).toBe(1);
    expect(await listImageIds()).toEqual([]);
  });

  it("uses a separate database name for assets", async () => {
    expect(IMAGE_DB_NAME).toBe("panel-pixel-assets");
  });
});

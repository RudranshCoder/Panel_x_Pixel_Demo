# Panel × Pixel

### The stories you watch. The worlds you read.

A personal, local-first archive for anime, manga, manhwa, and manhua. Track progress, keep notes and ratings, arrange your shelves, and back up your collection as a JSON file.

## 01 — What it does

| Feature | Description |
| --- | --- |
| Dashboard | Shows a featured title, collection summary, shelf, and tracking journal. |
| Libraries | Separate shelves for anime, manga, manhwa, and manhua. Each library supports search, filters, sorting (including last updated), favorites, and a grid view. |
| Title details | Edit title data, status, progress, score, genres, synopsis, notes, and cover or manga panel images. |
| Progress tracking | Update progress with status rules. Completed, planned, on-hold, and dropped states stay consistent. |
| Journal | Keeps every progress, status, completed, and added event, shown in pages of six. You can undo the last progress or status change. |
| Statistics | Shows counts by medium and status, plus your score distribution. |
| Settings | Display preferences, Local Data status, backup export and import, and archive reset. |
| Metadata lookup | Looks up a title on AniList by title and media type. Falls back to the bundled local catalog when AniList is unreachable. |

## 02 — Local-first data

- Your archive lives in this browser on this device. There is no account, server database, or cloud sync.
- Titles, journal, and preferences are saved in `localStorage` under the versioned key `panel-pixel-archive-v3`.
- Uploaded cover and panel images are saved in IndexedDB under the `panel-pixel-assets` database. Images larger than 2000 px on the long edge are scaled down to 2000 px before saving, which keeps backups smaller.
- Older data at `panel-pixel-demo-v2` is converted on first load. The old saved copy is kept.
- Clearing browser data, using a different browser, or moving to another device can lose the archive. Export a backup to keep a copy.
- The app asks the browser for persistent storage and shows its status in **Settings → Local Data**.
- A reminder banner appears when no backup exists or when the archive changed since the last backup.
- Changes saved in another open tab are loaded into this tab, and each save starts from the newest saved copy so tabs do not overwrite each other.

### Backup and restore

1. Open **Settings → Local Data**.
2. Select **Export backup**. The app downloads a JSON file with your titles, journal, preferences, and local images.
3. To restore, select **Import backup**, choose the JSON file, check the confirmation (title and image counts), and select **Import and replace**.
4. Import checks the file and images first. If anything fails, the current archive is not changed.
5. Backups with local images can be large. Files over 50 MB are rejected, and files over 20 MB show a warning before import.

## 03 — Technology

- Next.js 16.5.3 (App Router)
- React 19.3.1
- TypeScript 6.0.3
- Tailwind CSS 4.3.5 with a custom CSS design system in `src/app/globals.css`
- anime.js 5.1, Radix Dialog, lucide-react icons
- Fonts: Fraunces, Instrument Sans, IBM Plex Mono (bundled with Fontsource)
- Vitest 5.1 and fake-indexeddb for tests

The only server route is `GET /api/reference`, which queries AniList for title metadata. It uses no API key and stores nothing.

## 04 — Getting started

Requires Node.js 20.9 or newer and npm.

```bash
git clone https://github.com/RudranshCoder/Panel_x_Pixel.git
cd Panel_x_Pixel
npm ci
npm run dev
```

Open `http://localhost:3000`.

### Commands

```bash
npm run dev      # start the development server
npm run build    # create a production build
npm run start    # start the production server
npm run lint     # run ESLint
npm test         # run the Vitest suite
```

## 05 — Metadata lookup

When you select **Fetch reference** in the Add Title dialog or the title editor, the app sends your title and the selected media type to `/api/reference`. That route asks AniList for matching data. If AniList does not respond, the route searches the bundled `src/data/catalog.ts` entries for the same media type only. Lookup results fill the form but never save automatically; review and edit the fields before you save.

AniList does not provide all fields. Missing counts stay empty, and volume counts are never used as chapter totals.

## 06 — Artwork

Landscape fallback illustrations are local SVG scenes in the app. Cover images come from AniList's image service, and the bundled catalog uses AniList cover links. See [docs/design/artwork-credits.md](docs/design/artwork-credits.md) for credits.

## 07 — Documentation

- [Design system](docs/design/design-system.md)
- [Artwork credits](docs/design/artwork-credits.md)
- [Pinterest reference analysis](docs/design/pinterest-reference-analysis.md)

## 08 — Roadmap

- [x] Local-first archive with versioned storage
- [x] IndexedDB image storage and image cleanup
- [x] JSON backup export and import
- [x] Status and progress rules
- [x] AniList lookup with type-safe local fallback
- [x] Responsive layouts and reduced-motion support
- [x] Automated tests for data and storage
- [ ] Cloud sync (not planned; the archive is local-first)
- [ ] Additional metadata providers

## 09 — Author

**Rudransh Jaiswal**  
Developer · Anime & Manga Enthusiast  
[GitHub](https://github.com/RudranshCoder)

---

<p align="center"><b>Panel × Pixel</b><br/><i>Keep every story close.</i><br/>© 2026 Panel × Pixel</p>

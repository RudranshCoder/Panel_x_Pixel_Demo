# Panel × Pixel

### The stories you watch. The worlds you read.

A demo of a personal, local-first archive for anime, manga, manhwa, and manhua. Visitors can track progress, keep notes and ratings, arrange shelves, and export or import a JSON backup. The site loads sample titles and keeps changes only for the current visit, so a reload resets the demo.

## 01 — What it does

| Feature | Description |
| --- | --- |
| Dashboard | Shows a featured title, collection summary, shelf, and tracking journal. |
| Libraries | Separate shelves for anime, manga, manhwa, and manhua. Each library supports search, filters, sorting (including last updated), favorites, and a grid view. |
| Title details | Edit title data, status, progress, score, genres, synopsis, notes, and cover or manga panel images. |
| Progress tracking | Update progress with status rules. Completed, planned, on-hold, and dropped states stay consistent. |
| Journal | Keeps every progress, status, completed, and added event, shown in pages of six. You can undo the last progress or status change. |
| Statistics | Shows counts by medium and status, plus your score distribution. |
| Settings | Theme (dark, light, or match system), display preferences, demo data status, backup export and import, and demo data reset. |
| Metadata lookup | Looks up a title on AniList by title and media type. Falls back to the bundled local catalog when AniList is unreachable. |

## 02 — Demo data

- This is a demo site. It starts with sample titles and journal entries, and anyone can add any title and change progress, notes, or settings. Changes live in memory for the current page visit. There is no account, server database, or cloud sync.
- Visitors who add a title get a cover by default: the app looks up the AniList cover when it can, and otherwise uses one of six built-in cover styles that the visitor can pick in the Add title dialog.
- Reloading the page resets the demo to the sample titles. The only value kept in `localStorage` is the theme choice (`panel-pixel-theme`).
- Uploaded cover and panel images are stored in IndexedDB under the `panel-pixel-assets` database for the visit and removed after reload. Files up to 25 MB are accepted. Images larger than 2000 px on the long edge are scaled down to 2000 px before saving, and stored images stay under 2 MB.
- **Settings → Demo data** has backup export, backup import, and **Reset demo data** for the current visit.
- Backup status stays in **Settings → Demo data**.
- **Settings → Appearance** switches between Dark, Light, and Match system. The theme choice is kept after reload. Reset demo data returns the theme to Dark.

### Backup and restore

1. Open **Settings → Demo data**.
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
- Fonts: MADE Kenfolg for headings (self-hosted WOFF2 in `src/app/fonts/`; free licence is for personal use only — buy a commercial licence via `pixelsurplus.com/products/made-kenfolg` before commercial or public use), plus Newsreader, Outfit, and IBM Plex Mono (Fontsource)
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

When you select **Fetch reference** in the Add Title dialog or the title editor, the app sends your title and the selected media type to `/api/reference`. Adding a title with no cover also asks for its AniList cover. That route asks AniList for matching data. If AniList does not respond, the route searches the bundled `src/data/catalog.ts` entries for the same media type only. Lookup results fill the form but never save automatically; review and edit the fields before you save.

AniList does not provide all fields. Missing counts stay empty, and volume counts are never used as chapter totals.

## 06 — Artwork

Landscape fallback illustrations are local SVG scenes in the app. Cover images come from AniList's image service, and the bundled catalog uses AniList cover links with local copies in `public/art/` as a fallback. See [docs/design/artwork-credits.md](docs/design/artwork-credits.md) for credits.

## 07 — Documentation

- [Design system](docs/design/design-system.md)
- [Artwork credits](docs/design/artwork-credits.md)
- [Pinterest reference analysis](docs/design/pinterest-reference-analysis.md)

## 08 — Roadmap

- [x] Demo archive with in-memory session data and a demo tag
- [x] Temporary IndexedDB image storage and image cleanup
- [x] JSON backup export and import
- [x] Status and progress rules
- [x] AniList lookup with type-safe local fallback
- [x] Responsive layouts and reduced-motion support
- [x] Automated tests for data, backups, and images
- [ ] Cloud sync (not planned; the demo is browser-only)
- [ ] Additional metadata providers

## 09 — Author

**Rudransh Jaiswal**  
Developer · Anime & Manga Enthusiast  
[GitHub](https://github.com/RudranshCoder)

---

<p align="center"><b>Panel × Pixel</b><br/><i>Keep every story close.</i><br/>© 2026 Panel × Pixel</p>

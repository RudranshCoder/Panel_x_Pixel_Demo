# Panel × Pixel design system

## Direction

The interface is a dark, quiet editorial archive. It combines distinctive sans-serif headlines, quiet literary accents, clear interface text, ledger-like figures, cinematic low-key surfaces, and physical shelf metaphors. Artwork and titles carry the composition. One burnt-orange accent marks active states and primary actions. Surfaces use the optional Obsidian Editorial palette so cover art and spines stay in focus.

## Color tokens

Defined in `src/app/globals.css`:

| Role | Token | Value |
| --- | --- | --- |
| Page background (Obsidian) | `--ink` | `#0c0b0b` |
| Sidebar and deep background | `--ink-2` | `#100e0d` |
| Panel surface (Card) | `--panel` | `#151312` |
| Primary text (Warm Ivory) | `--paper` | `#f1e9dd` |
| Secondary text (Muted) | `--muted` | `#a99c90` |
| Faint text | `--faint` | `#8c8076` |
| Accent (Burnt Orange) | `--ember` | `#d97752` |
| Soft accent | `--ember-soft` | `#e39b7b` |
| Hairline border | `--hair` | `#34302d` |
| Strong border | `--hair-2` | `#4a423c` |
| Success text (Sage) | `--sage` | `#8d9d7a` |
| Warning text | `--amber` | `#ddb380` |

Status colors: planned `#8c8076`, in progress `#d97752`, completed `#8d9d7a`, on hold `#ddb380`, dropped `#625850`.

Elevated and hover surfaces use warm steps such as `#211c19` and `#2a2420`. Avoid colored glows and decorative gradients behind artwork.

## Typography

The **Quiet Modernist** pairing loads in `src/app/layout.tsx` from self-hosted Fontsource variable `wght.css` files, without runtime Google Fonts requests:

- Display and headings: **Bricolage Grotesque Variable** (`--display`), with Hanken Grotesk, Arial, and sans-serif fallbacks. Page and hero titles use weight 600; section headings use 500. Tracking stays tight at large sizes.
- Small serif accents (card titles, journal rows, brand text, shelf lettering): **Petrona Variable** (`--serif`), with Georgia and serif fallbacks. Literary accents use weights 400–500.
- Interface and body: **Hanken Grotesk Variable** (`--sans`), with Arial and sans-serif fallbacks. Body text uses 400; labels, buttons, and form emphasis use 500.
- Numbers, counts, and keyboard hints: **JetBrains Mono Variable** (`--mono`), with Courier New and monospace fallbacks. The variable face includes real 400 and 500 weights, rather than synthesized bold.

The existing four-token architecture and responsive type sizes remain. Large headings keep their current line heights and negative tracking; small interface text retains neutral or slightly positive tracking. Monospace is limited to figures, counts, and keyboard hints; labels and metadata use Hanken Grotesk. Numerals retain tabular figures.

## Spacing and layout

- Base font size is 14 px. Panels use about 24–28 px vertical padding and sit on a full-width column.
- Desktop uses a 98 px side rail (`--side: 98px`). Small screens switch to a menu drawer and a top bar.
- Dashboard leads with a featured title carousel that advances every 5 seconds, then summary counts, a short shelf, and the journal. The carousel and shelf order are shuffled fresh when the dashboard loads. It pauses on hover, touch drags, keyboard focus, reduced motion, and hidden tabs. Manual slide changes are announced to screen readers, while auto-advance stays silent. Posters and carousel cards have no number badges.
- Anime grid: 6 columns on desktop, 4 columns at 1180 px or less, 3 columns from 761 to 900 px, and 2 columns at 760 px or less. Other libraries use the shared responsive poster grid.
- Manga uses a paper-gallery treatment: a shelf of standing books, a panel backdrop (uploaded panel or cover collage), and a record card.
- Manhwa uses a neutral dark bookshelf: obsidian wall, warm grey cloth spines with light ink, a dark ledge, and the active book stepping forward.
- Manhua uses a handscroll strip with a focused leaf and a record panel.
- Dialogs use a shared sheet with a title, close button, and visible focus.

## Components

- Buttons: solid paper/ember primary treatment, bordered secondary, ghost text. Minimum touch height is 44 px on small screens.
- Posters: 2:3 ratio, square or 2–4 px corners. Favorite buttons have explicit `aria-pressed` labels.
- Chips: pill-shaped filters; selected chips use the paper fill with dark text.
- Status badges: dot plus label, color-coded by status.
- Progress: numeric value plus bar, ring, or dial. Transitions respect `prefers-reduced-motion` and the in-app Reduce motion setting.
- Forms: labelled fields with hints, inline validation messages (`role="alert"` for errors, `role="status"` for updates), and a confirmation dialog for status changes that reset or raise progress.
- Local Data: Settings rows show session status and last backup time. Export and import use regular buttons; import requires confirmation with title and image counts.
- Themes: Dark, Light, and Match system. Dark mode uses warm charcoal surfaces, lifted hairlines, and a softer terracotta accent. Light mode swaps the surface tokens to warm paper tones while keeping the ember accent.

## Imagery and fallback art

Each entry has a cover style (`sunset`, `winter`, `city`, `forest`, `moon`, `sea`). When no cover is present, posters show the matching cover illustration from `public/art/covers/` and wide art uses the local SVG landscape scene. Remote covers are normal `http(s)` URLs. Uploaded covers and panels are stored in IndexedDB and shown through temporary object URLs that are revoked on change.

## Accessibility and responsiveness

- Visible `:focus-visible` outlines in ember.
- Dialogs have accessible titles and descriptions; forms have labels and input names.
- Interactive controls that toggle state expose `aria-pressed` or `aria-expanded`.
- Live regions announce messages and import status without moving focus.
- Check layouts at 375, 390, 768, 1024, and 1440 px. The page must not scroll sideways at any of these widths.
- Respect both the system reduced-motion preference and the in-app setting.

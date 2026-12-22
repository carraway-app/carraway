# Carraway design system: Kontor

Kontor ("office") sets every content area on a tinted ground as a framed area with a clear head. Structure comes from areas, typography and hairlines. The system has two themes, a white light theme and a near-black dark theme, and one petrol accent that fits the Carraway brand. Kontor is the only variant (decision 572); the earlier one-surface variant and its switches are gone.

`tokens.json` is the source of truth. `pnpm --filter @carraway/ui tokens` generates `packages/ui/src/styles/tokens.css`. Components live in `packages/ui` and use only semantic tokens.

## Principles

- **Ground and areas.** Shell, header and context header sit on the ground (`--cw-ground`). Every content area is framed on `--cw-bg`. Nothing lies loose on the ground by accident.
- **One frame per level.** An area inside an area becomes a sub-section with a hairline. There are no double frames.
- **Serif for reading, sans for working.** Newsreader sets page titles, area titles and large figures. Inter Tight sets body text, controls, labels and table figures.
- **One accent.** Petrol marks the active place, focus, checked controls and at most one highlighted value per view. Status colours stay distinct from it.
- **Margin column for structure.** Long pages put the section name, a short note and margin notes in a left margin column. The content keeps a reading width of about 70 characters.
- **Visible provenance.** Every calculated number keeps its provenance control (`Herkunft`). Numbers are right-aligned with tabular figures.
- **Two equal themes.** Dark is the default. All text reaches at least 4.5:1, and lines and controls reach 3:1, in both themes.

## Language

- German is the source language and every text has an English version. Use short, factual and neutral sentences with familiar fund terms (as-of date, capital call, distribution, NAV, TVPI, DPI).
- Buttons describe their action, for example "Record valuation". Avoid generic labels such as "OK".
- Examples use fictional funds, companies and people ("Example Fund I", "Company A").
- German locale examples are `12.400.000 €`, `1,42x`, `8,4 %` and `30.09.2026`.
- Avoid em dashes and emoji in the interface.

## Levels

The level rule decides which surface and which edge an element gets. It also prevents a box inside a box.

| Level | Surface | Edge | Use |
|---|---|---|---|
| Ground | `--cw-ground` | none | Behind everything: shell, header, context header, tab bar, jump marks. |
| Area | `--cw-bg` | 1 px `--cw-area-line`, radius `--r-l` (10 px) | `Karte`, `app-karte`, `Abschnitt`, metric row, quarter band. A head bar (`--cw-area-head`, hairline below) when the area starts with its head. |
| Sub-section | `--cw-bg` | 1 px `--cw-line` on top | An area inside an area, groups in `Kennwerte`, an empty state. A metric row inside an area loses its frame and sits between two hairlines. |
| Floating | `--cw-raised` | `--cw-line-strong` border plus `--cw-schatten` | Dialog, side panel, menu, popover, result list, a lifted row while dragging. |

Rules:

1. Floating surfaces and the active area tile can use a shadow. Areas have a frame, never a shadow.
2. Put every content block in an area. Notes, empty lines and key values that belong to a block go inside its area, not between areas.
3. `--cw-surface-2` is for small elements: tracks of segments and switches, loading placeholders, inline code and counters. It is never used for a container.
4. An area inside an area becomes a sub-section automatically. `komponenten.css` turns any `cw-karte`, `app-karte`, `cw-ebene-karte` or `cw-abschnitt` inside another one into a hairline sub-section.
5. Notices are a stroke, not a box. `Hinweis` and `Randnotiz` use a 2 px accent stroke at the start, or a danger stroke for errors.

`pnpm design:kontrast` checks the step between area and ground (at least 1.25 : 1 in dark, 1.1 : 1 in light) together with all other pairs.

### Sidebar and area bar

- **Area bar.** In windows wider than 807 px a narrow bar in dark petrol (`--cw-areabar`, both themes) sits left of the sidebar. It holds one Phosphor Light icon per area: Work, Portfolio, Funds and investors (with Finance), Relationships, Data. Areas without a visible entry are left out. An icon leads to the first visible page of its area. A mint tile with a dark icon marks the active area. Arrow keys, Home and End move within the bar.
- **Footer in the bar.** At the bottom of the bar sit the setup progress (ring with a counter such as `3/5`, hidden once setup is complete) and a round button with the initials. The account menu opens up and to the right. It holds the full name, language, settings, administration, help, sign-out and the legal links (imprint, privacy, terms) as external entries. The bar scrolls when the window is low, so icons never collide with the footer.
- **Context column.** The petrol sidebar (a gradient from `--cw-sidebar-start` to `--cw-sidebar` in both themes) next to the bar shows only the active area's groups. Group heads are plain headings and cannot be collapsed: all entries are always visible and the column scrolls. Exactly one entry carries `aria-current="page"`. Every entry has its own Phosphor Light icon.
- **Collapsed column.** Collapsed, the column shows icons only. Each entry, the fund switcher (icon `CaretUpDown`), the expand button and the back link show an instant hint on pointer and keyboard focus, in the same form as the area bar. The hint is drawn outside the scroll area (`app-hinweis`, fixed position), so it is never clipped.
- **Exactly one mark.** A page marks one area icon and at most one entry. Pages reached from the account menu (settings, help) mark no area icon; the column keeps the last area. Long entry names wrap instead of being cut.
- **Narrow windows.** Below 808 px there is no area bar. The sidebar becomes a drawer with the full navigation under plain group heads, the fund switcher and its own footer (setup, account with full name, legal links).
- **Logo.** On dark ground (sidebar, drawer, collapsed) the logo uses its light variant (class `cw-logo--licht` on `<Logo />`), in both themes. On light ground it follows the theme. The mark comes from fixed-colour files (`carraway-mark-licht.svg`, `carraway-mark-tinte.svg` and the large versions), chosen in CSS, so the system colour scheme cannot flip it. The wordmark keeps `top: 0.08em`. The contrast check covers the light mark on sidebar and bar and the dark mark on light ground.

## Colours

### Petrol accent

| | Light | Dark |
|---|---|---|
| `--cw-accent`, `--cw-focus` | `#0B6670` (`petrol-650`) | `#70CCD2` (`petrol-300`) |
| `--cw-accent-tint` | `rgba(11, 102, 112, 0.08)` | `rgba(112, 204, 210, 0.12)` |
| `--cw-on-accent` | `#FFFFFF` | `#121212` |
| Accent as text on the background | 6.67:1 | 10.04:1 |
| Accent as text on selected rows | 5.54:1 | 8.11:1 |
| Accent as text on its tint | 5.92:1 | 8.08:1 |
| Text on an accent fill (`on-accent`) | 6.67:1 | 10.04:1 |
| Focus ring on the background, 3:1 required | 6.67:1 | 10.04:1 |
| Field border (`--cw-line-control`), 3:1 required | 4.75:1, lowest 3.94:1 on selected | 5.57:1, lowest 4.50:1 on selected |

Why this petrol: it is close to the brand petrol (`#096D69`) but bluer. The bluer hue keeps it apart from the success green. The light value is dark enough for text on white, on selected rows and on its own tint. The dark value is light enough to read as a link on near-black without glowing. Several other blue-greens were tested and rejected. A greener sea green was too close to success. A bluer cyan was too close to information. Lighter teals fell under 4.5:1 on the tint.

Distinctness from status colours. `pnpm design:kontrast` measures OKLab ΔE×100 between the accent and success, warning and danger. It does this for normal vision and simulated protan, deutan and tritan vision (Machado 2009), with a minimum of 10 in every view:

| Accent against | Light (normal / protan / deutan / tritan) | Dark |
|---|---|---|
| Success | 14 / 15 / 14 / 11 | 17 / 18 / 17 / 12 |
| Warning | 14 / 14 / 13 / 14 | 21 / 18 / 22 / 21 |
| Danger | 26 / 13 / 15 / 30 | 26 / 17 / 10 / 32 |

Under tritan vision a blue-green and a green look almost the same hue, so hue cannot separate them. Lightness does: success is darker than the accent in both themes (`#1E4C0E` in light, `#6AAE4C` in dark). Success and warning also moved slightly towards yellow, and danger towards red. In addition, a status never relies on colour. It always carries a dot, an icon or a word (rule below).

| Use | Treatment |
|---|---|
| Active navigation | Mint area tile and a softly tinted row with mint text and icon |
| Focus | 2 px `--cw-focus` outline around the focused control |
| Links | Underlined in text colour; quiet buttons underline in `--cw-line-control` |
| Checked controls | Checkbox, radio and switch in the accent |
| Highlighted metric | Value in the accent, one per row |
| Table row hover | `--cw-accent-tint`; the current row uses `--cw-selected` with a 2 px accent stroke |
| Charts | At most one highlighted series (`--cw-chart-2`) |

Primary buttons use petrol and change shade on hover. Active tabs use a 2 px rule in text colour, not the accent.

### Tokens in both themes

Primitives (`--p-…`) are fixed palette values that only semantic tokens read. Components and pages use only semantic tokens (`--cw-…`). The earlier aliases `surface`, `field` and `primary-hover` are removed: use `bg` for surfaces and fields and `accent` for the primary button on hover.

| Token | Dark | Light | Role |
|---|---|---|---|
| `--cw-bg` | `#121212` (nacht-950) | `#FFFFFF` (weiss) | The one main surface: application, header, context header, sections and tables. |
| `--cw-surface-2` | `#1B1B1B` (nacht-900) | `#F2F2F1` (papier-100) | Small elements only: tracks of segments and switches, loading placeholders, inline code. Never a container. |
| `--cw-raised` | `#1F1F1F` (nacht-880) | `#FFFFFF` (weiss) | Floating surfaces only: dialog, side panel, menu, popover, result list. Always with `--cw-schatten`. |
| `--cw-hover` | `#1B1B1B` (nacht-900) | `#F7F7F6` (papier-50) | Hover on the main surface (rare; most hovers underline instead). |
| `--cw-hover-raised` | `#262626` (nacht-850) | `#EAEAE9` (papier-200) | Hover and keyboard focus in menus and result lists. |
| `--cw-selected` | `#262626` (nacht-850) | `#EAEAE9` (papier-200) | Selected rows and items, pressed segments. |
| `--cw-well` | `#171717` (nacht-920) | `#F2F2F1` (papier-100) | Track beneath cards in board columns. |
| `--cw-tile` | `#EDEDED` (nacht-100) | `#EAEAE9` (papier-200) | Initial tile and avatar. |
| `--cw-on-tile` | `#121212` (nacht-950) | `#151515` (tinte-900) | Letter on initial tiles and avatars. |
| `--cw-thumb` | `#3A3A3A` (nacht-700) | `#FFFFFF` (weiss) | Selected segment on the `surface-2` track. |
| `--cw-line` | `#2E2E2E` (nacht-800) | `#E3E3E2` (papier-300) | Hairline: table rows, dividers, sub-sections, the edge between sidebar and content. |
| `--cw-line-strong` | `#4A4A4A` (nacht-650) | `#A6A6A5` (papier-500) | Borders of floating surfaces and quiet outlines. |
| `--cw-rule` | `#EDEDED` (nacht-100) | `#151515` (tinte-900) | Section rule in text colour: opens a section (`Karte`, `Abschnitt`, metric row, table head, dialog top edge); 2 px above the totals row. |
| `--cw-table-head` | `#1B1B1B` (nacht-900) | `#F2F2F1` (papier-100) | Band behind the column heads of a table. |
| `--cw-subtotal` | `#262626` (nacht-850) | `#EAEAE9` (papier-200) | Tinted subtotal row of a group in a table. |
| `--cw-line-control` | `#8C8C8C` (nacht-450) | `#737372` (stein-500) | Borders of fields and controls, 3:1 on every surface. |
| `--cw-text` | `#EDEDED` (nacht-100) | `#151515` (tinte-900) | Text and titles. |
| `--cw-text-muted` | `#ABABAB` (nacht-300) | `#545453` (stein-700) | Secondary text, labels, table heads, inactive navigation. |
| `--cw-text-subtle` | `#969696` (nacht-400) | `#646463` (stein-600) | Hints, placeholders, counts. Still 4.5:1. |
| `--cw-text-disabled` | `#5E5E5E` (nacht-550) | `#A0A09F` (stein-300) | Disabled text (exempt from the contrast rule). |
| `--cw-accent` | `#70CCD2` (petrol-300) | `#0B6670` (petrol-650) | Petrol: links on hover, focus, checked controls, the one highlighted metric or series. |
| `--cw-accent-tint` | `rgba(112, 204, 210, 0.12)` | `rgba(11, 102, 112, 0.08)` | Row hover in tables, the next step in a checklist. |
| `--cw-on-accent` | `#121212` (nacht-950) | `#FFFFFF` (weiss) | Text and knobs on an accent fill (switch, completed step). |
| `--cw-focus` | `#70CCD2` (petrol-300) | `#0B6670` (petrol-650) | Focus ring and focused field border. |
| `--cw-field` | `#1D2426` | `#F7F9F9` | Input background. |
| `--cw-primary` | `#70CCD2` | `#0B6670` | Primary button fill. |
| `--cw-primary-hover` | `#96DBDF` | `#08555E` | Primary hover and pressed states. |
| `--cw-on-primary` | `#121212` (nacht-950) | `#FFFFFF` (weiss) | Text on the primary button. |
| `--cw-inverse` | `#EDEDED` (nacht-100) | `#151515` (tinte-900) | Inverted tiles: current step and pressed segments. |
| `--cw-on-inverse` | `#121212` (nacht-950) | `#FFFFFF` (weiss) | Text on inverted tiles. |
| `--cw-success` | `#6AAE4C` (gruen-300) | `#1E4C0E` (gruen-700) | Status colour for text, dots and icons; 4.5:1 on all surfaces. |
| `--cw-success-tint` | `rgba(106, 174, 76, 0.14)` | `rgba(30, 76, 14, 0.10)` | Status tint; text on top uses `--cw-text`. |
| `--cw-warning` | `#F2D850` (gelb-300) | `#5E4D00` (gelb-700) | Status colour for text, dots and icons; 4.5:1 on all surfaces. |
| `--cw-warning-tint` | `rgba(242, 216, 80, 0.14)` | `rgba(94, 77, 0, 0.12)` | Status tint; text on top uses `--cw-text`. |
| `--cw-danger` | `#FF7A86` (rot-300) | `#B42318` (rot-700) | Status colour for text, dots and icons; 4.5:1 on all surfaces. |
| `--cw-danger-tint` | `rgba(255, 122, 134, 0.14)` | `rgba(180, 35, 24, 0.09)` | Status tint; text on top uses `--cw-text`. |
| `--cw-info` | `#7EA8FF` (blau-300) | `#2556B8` (blau-700) | Status colour for text, dots and icons; 4.5:1 on all surfaces. |
| `--cw-info-tint` | `rgba(126, 168, 255, 0.14)` | `rgba(37, 86, 184, 0.10)` | Status tint; text on top uses `--cw-text`. |
| `--cw-neutral` | `#ABABAB` (nacht-300) | `#545453` (stein-700) | Status colour for text, dots and icons; 4.5:1 on all surfaces. |
| `--cw-neutral-tint` | `rgba(237, 237, 237, 0.08)` | `rgba(21, 21, 21, 0.05)` | Status tint; text on top uses `--cw-text`. |
| `--cw-kat-grau` | `#ABABAB` (nacht-300) | `#646463` (stein-600) | Option colour for custom fields. |
| `--cw-kat-gruen` | `#6AAE4C` (gruen-300) | `#1E4C0E` (gruen-700) | Option colour for custom fields. |
| `--cw-kat-blau` | `#7EA8FF` (blau-300) | `#2556B8` (blau-700) | Option colour for custom fields. |
| `--cw-kat-violett` | `#B49BFF` (violett-300) | `#6B47C9` (violett-700) | Option colour for custom fields. |
| `--cw-kat-tuerkis` | `#4FC9B8` (tuerkis-300) | `#0F7C70` (tuerkis-700) | Option colour for custom fields. |
| `--cw-kat-rose` | `#FF7A86` (rot-300) | `#B42328` (rose-700) | Option colour for custom fields. |
| `--cw-kat-sand` | `#CDBB8C` (sand-300) | `#7E6E45` (sand-700) | Option colour for custom fields. |
| `--cw-chart-1` | `#EDEDED` (nacht-100) | `#151515` (tinte-900) | Main series (text colour). |
| `--cw-chart-2` | `#70CCD2` (petrol-300) | `#0B6670` (petrol-650) | The single highlighted series (accent). |
| `--cw-chart-3` | `#ABABAB` (nacht-300) | `#545453` (stein-700) | Comparison and plan, dashed. |
| `--cw-chart-4` | `#7EA8FF` (blau-300) | `#2556B8` (blau-700) | Further series. |
| `--cw-chart-5` | `#CDBB8C` (sand-300) | `#7E6E45` (sand-700) | Further series. |
| `--cw-chart-6` | `#B49BFF` (violett-300) | `#6B47C9` (violett-700) | Further series. |
| `--cw-chart-neutral` | `#6E6E6E` (nacht-500) | `#8A8A89` (stein-400) | Neutral columns behind the highlight. |
| `--cw-scrim` | `rgba(0, 0, 0, 0.66)` | `rgba(21, 21, 21, 0.32)` | Dimmed background behind dialogs. |
| `--cw-schatten` | `rgba(0, 0, 0, 0.55)` | `rgba(21, 21, 21, 0.14)` | Shadow colour for floating surfaces. The only shadow in the system. |
| `--cw-document` | `#FFFFFF` (weiss) | `#FFFFFF` (weiss) | Document and PDF paper, white in both themes. |
| `--cw-qr-grund` | `#FFFFFF` (weiss) | `#FFFFFF` (weiss) | QR background, identical in both themes. |
| `--cw-qr-modul` | `#050505` (schwarz) | `#050505` (schwarz) | QR modules. |

Primitives: `weiss` #FFFFFF · `papier-50` #F7F7F6 · `papier-100` #F2F2F1 · `papier-200` #EAEAE9 · `papier-300` #E3E3E2 · `papier-500` #A6A6A5 · `stein-300` #A0A09F · `stein-400` #8A8A89 · `stein-500` #737372 · `stein-600` #646463 · `stein-700` #545453 · `tinte-900` #151515 · `schwarz` #050505 · `nacht-950` #121212 · `nacht-920` #171717 · `nacht-900` #1B1B1B · `nacht-880` #1F1F1F · `nacht-850` #262626 · `nacht-800` #2E2E2E · `nacht-700` #3A3A3A · `nacht-650` #4A4A4A · `nacht-550` #5E5E5E · `nacht-500` #6E6E6E · `nacht-450` #8C8C8C · `nacht-400` #969696 · `nacht-300` #ABABAB · `nacht-100` #EDEDED · `petrol-650` #0B6670 · `petrol-300` #70CCD2 · `gruen-700` #1E4C0E · `gruen-300` #6AAE4C · `gelb-700` #5E4D00 · `gelb-300` #F2D850 · `rot-700` #B42318 · `rot-300` #FF7A86 · `rose-700` #B42328 · `blau-700` #2556B8 · `blau-300` #7EA8FF · `violett-700` #6B47C9 · `violett-300` #B49BFF · `tuerkis-700` #0F7C70 · `tuerkis-300` #4FC9B8 · `sand-700` #7E6E45 · `sand-300` #CDBB8C.

The dark theme is near-black (`#121212`), not pure black. Floating surfaces step up slightly (`#1F1F1F`) and carry a deeper shadow. The light theme is white with warm-neutral greys. Neither theme has a green or blue tint in its neutrals.

### Applying themes

```css
:root { --p-…: …; /* primitives, type and dimensions */ }
:root, :root[data-theme="dunkel"] { color-scheme: dark;  --cw-bg: var(--p-nacht-950); … }
:root[data-theme="hell"]          { color-scheme: light; --cw-bg: var(--p-weiss); … }
@media (prefers-color-scheme: light) { :root[data-theme="system"] { color-scheme: light; … } }
```

- Without `data-theme` on `<html>`, the theme is dark. `system` follows the operating system.
- The choice is made in the account menu or under Settings, Appearance. It is saved per person (`GET`/`PATCH /thema`) and in the browser under `carraway.thema`. A script in `apps/web/index.html` applies it before first paint.

### Status, categories, charts

- Status: success (green), warning (yellow only, never orange), danger (red), information (blue), neutral. Status colours are text and icon colours with 4.5:1 on every surface. `Status` shows a 6 px dot in the status colour followed by the label in text colour. **Colour is never the only signal.**
- Option colours for custom fields (`--cw-kat-…`) use a border at 55 % and a fill at 14 %, with text in `--cw-text`.
- Charts: `chart-1` main series (text colour), `chart-2` the single highlighted series (accent), `chart-3` comparison (dashed), `chart-4` to `-6` further series, `chart-neutral` for columns behind the highlight.

### Contrast check

`pnpm design:kontrast` (`scripts/design/kontrast.mjs`, also in CI) checks every pair in `color.kontrast` against WCAG 2.2 AA in both themes: 4.5:1 for text and 3:1 for lines, controls and chart series. Translucent tints are composited over their surface. It also checks the distinctness pairs in `color.unterscheidbar`. Finally it rejects literal colours and primitives in stylesheets. `--tabelle` prints every value.

## Type

| Style | Family | Size / line | Weight | Use |
|---|---|---|---|---|
| `display` | Newsreader | 36 / 1.1 | 400 | Page title, once per page (`display-mobil` 28 px) |
| `kennzahl-reihe` | Newsreader | 30 / 1.12 | 400 | Values in a metric row (24 px on narrow windows) |
| `kennzahl` | Newsreader | 24 / 1.15 | 400 | Single metric, primary values in `Kennwerte` |
| `titel` | Newsreader | 22 / 1.25 | 400 | Dialog titles, large sections, `Herkunft` |
| `untertitel` | Newsreader | 19 / 1.3 | 400 | Section and card titles, titles in the margin column |
| `text` | Inter Tight | 15 / 1.5 | 400 | Body, fields, tables, navigation |
| `hauptreiter` | Inter Tight | 15 / 1.3 | 500 (600 active) | Tabs |
| `text-stark` | Inter Tight | 14 / 1.35 | 500 | Buttons |
| `klein` | Inter Tight | 13 / 1.45 | 400 | Table heads, labels of metrics, hints, notes |
| `beschriftung` | Inter Tight | 12 / 1.35 | 500 | Menu group heads in sentence case. Sidebar headings use spaced capitals. |
| `zahl` | Inter Tight | 15 / 1.4 | 400 | Figures in tables, with tabular figures |
| `code` | IBM Plex Mono | 13 | 400 | Codes, hashes, API keys only |

- Each style generates `--fs-…`, `--lh-…` and `--fw-…`, and a class `.cw-t-<name>`.
- **Figures.** `--font-zahl` (Inter Tight) with `font-variant-numeric: tabular-nums` sets figures in tables, dates in lists, counters and deltas (`.cw-zahl`, `.cw-zahlen`). Newsreader figures in metrics use `lining-nums tabular-nums`. Monospace is no longer used for figures.
- **Fonts** are self-hosted as variable WOFF2 files with a Latin subset that includes German umlauts and ß (`packages/ui/src/schriften`, loaded by `styles/schriften.css`). Newsreader covers weights 200 to 800 (about 58 KB) and Inter Tight covers 100 to 900 (about 45 KB). The optical-size axis of Newsreader was left out because it more than doubles the file. IBM Plex Mono stays for code. All three use the SIL Open Font License 1.1. The licence texts sit next to the fonts.
- PDF reports and e-mails use their own fonts and are not part of this system.

## Amounts

- **Headline figures** (metric rows) are shortened (`4,5 Mio. €`, `€4.5m`). A row is only shortened if every non-zero figure in it is at least one million; otherwise all figures show whole currency units. One row never mixes both.
- **Tables** show whole currency units.
- **Bookings, capital calls, interest and payments** show cents, including the capital accounts built from them.
- A shortened or rounded amount names the exact value in its `title` or in its provenance.
- Inputs, files and reports are not rounded or shortened.
- In the web application use `Betrag` and `kurzeReihe` (`apps/web/src/komponenten/Betrag.tsx`).

## Dimensions and shapes

- Spacing grid: `s-0` 4 · `s-1` 8 · `s-1h` 12 · `s-2` 16 · `s-3` 24 · `s-4` 32 · `s-5` 40 · `s-6` 48 · `s-7` 64 · `s-8` 80. Inside components 8, between fields 12, between blocks 16 to 24, between sections 24 to 32.
- Radii: controls use `r-s` (5 px), areas use `r-l` (10 px). `r-voll` is only for dots, avatars, switch tracks and step markers.
- Heights: `h-xs` 28 · `h-s` 32 · `h-m` 40 · `h-l` 48 (header). CRM grid row 48, table row `zeile` 40, dense row `zeile-dicht` 32. On touch screens `h-xs` grows to 36 and `h-s` to 40. Hit areas are at least 24 × 24 px.
- Page: margin `seitenrand` 32 px (16 px on phones), margin column `randspalte` 200 px with a gap of 40 px (`randspalte-luecke`), reading width `lesebreite` 70ch. Sidebar 240 px, collapsed 56 px.
- **Shadow rule.** There is exactly one shadow colour (`--cw-schatten`), used for the active area tile and floating surfaces including `0 8px 24px` for menus and popovers, `0 20px 48px` for dialogs, `0 2px 8px` for a dragged row.

## Fields and actions

Group related fields and leave a larger gap before a new group. Keep labels above their controls and help text close to the field. Text, number and date fields, selects and text areas use a lightly tinted `--cw-field` surface with a rounded 1 px `--cw-line-control` border. Reserve room for native indicators and select arrows. On focus, use a 2 px petrol outline without moving neighbouring fields. Show a short error at the affected field after interaction or a submit attempt. Opening a blank form should leave it neutral.

Give each action group one primary petrol button. Secondary buttons have quiet outlines and a tinted hover. Use text links for navigation, labelled icon buttons for familiar tools and danger styling for destructive actions. Keep the primary action at the end of dialog footers and group the alternative actions together. Preserve visible focus, keyboard order, and reduced motion. Menus and popovers may use a subtle translucent layer with a solid fallback. Keep the data and dialog surfaces opaque.

## Navigation and daily workflows

- Keep the same line breaks before, during and after selection. Reserve the marker space on every row and keep the label weight stable. Long labels may wrap. Counts and shortcuts must remain readable.
- From 808 through 1100 px the context column starts collapsed. Its toggle is independent of the desktop preference. Below 808 px an object drawer offers a direct area switcher above the local navigation.
- A task link opens its record at the relevant task and highlights the row. When a prerequisite blocks an action, name it and link to it. Avoid directions such as “below” that depend on the layout.
- Label local selectors by their purpose, especially when the global fund and the target of an action can differ. Keep dates and the primary action together. Place secondary details below the title. Highlight one key value per metric row. Keep every stage of a quarterly workflow visible by wrapping the steps.
- Put scoped search and filtering first. Group view selection, columns, grouping and export separately. Show applied filters with a count or active chips. Keep labels available for icon controls. On narrow screens preserve sorting in a single control above the cards. Indicate additional columns when horizontal scrolling is needed.
- Use concise empty states with a reason and a useful next action where one is available. Preserve compact empty rows in tables.

## Page grid with a margin column

`Seitenraster` holds `Abschnitt` blocks one below the other, 16 px apart. Each `Abschnitt` is a framed area with a margin column (`rand`) and the content. If the content would get narrower than about 60 % of the width, the margin column folds above the section. No media query is needed (flex-wrap "sidebar" pattern). Prose inside the content (`p`, lists, `.cw-lesetext`) is limited to `--lesebreite`, while tables and grids use the full width.

```tsx
import { Abschnitt, Button, Randnotiz, Seitenraster } from "@carraway/ui";

<Seitenraster>
  <Abschnitt
    titel="Grundlagen"
    unterzeile="Entwurf vom 02.10.2026"
    rand={
      <Randnotiz aktion={<Button variante="ruhig">Ausgangswert festlegen</Button>}>
        Für diesen Stichtag fehlt der Ausgangswert.
      </Randnotiz>
    }
  >
    <p>Fließtext bleibt bei rund 70 Zeichen.</p>
    <Tabelle … />
  </Abschnitt>
  <Abschnitt marke="A" titel="Liquidität" aktionen={<Button variante="ruhig">Verlauf</Button>}>
    …
  </Abschnitt>
</Seitenraster>
```

| Prop | Purpose |
|---|---|
| `titel`, `ebene` | Section name in the margin column (Newsreader, h2 by default). Names the region. |
| `marke` | Large mark above the title, for example the letter of a criterion. |
| `unterzeile` | Short detail below the title (date, state). |
| `aktionen` | Quiet actions in the margin column. |
| `rand` | Further margin content, usually `Randnotiz`. |

`Randnotiz` is a note with a 2 px accent stroke (`ton="fehler"` uses danger) and an optional quiet action below.

## Shell

- **Area bar and sidebar** as described under Levels. Mark and toggle on top of the sidebar, then the fund selector, then grouped navigation under plain group heads. A translucent surface separates the fund selector from the navigation. Rounded rows with space between them distinguish individual links.
- **Header** 48 px with breadcrumbs, search in a rounded field (Ctrl+K or ⌘K opens the search dialog), and follow-ups.
- **Context header** (`Seitenkopf`): a Newsreader title at weight 400 with status and details, as-of menu, "⋯" and main action, always in this order with the single main action outermost (decision 551). Further actions go into "⋯". An optional `untertitel` states the purpose of the page in one line below the title; longer explanations go into the info button, not into a paragraph above the content. It is sticky with a hairline below and measures its own height (`--kontextkopf-h`), so sticky tabs and jump marks below line up.
- **Metric row** (`KennzahlenReihe`) below the header: a framed area with thin dividers between cells; inside another area it sits between two hairlines. Values are large Newsreader figures and labels are small muted sans. Use the available row width to split six metrics into 3 + 3 or 2 + 2 + 2 and four into 2 + 2. A footnote spans the whole row.
- **Filter bars** align the bottom edges of inputs and selects within each line, including date ranges with a group label. Centre checkboxes against the controls. Keep the two dates together when the bar wraps.
- **Dense tables** keep dates, monetary amounts, short headings and action labels intact. Break long headings between words. Give company names a single line and keep the full name available when shortened. Allow explanatory text to flow. Scroll wide tables inside their own focusable region. Reserve room for pinned actions and keep the journal amount visible on small screens.
- **Tabs**: text tabs with 24 px gaps. The active tab has a 2 px underline in text colour. Counts are plain muted figures.
- **Tables**: head in small muted sans on a tinted band (`--cw-table-head`) above a `--cw-line-strong` divider. Rows are separated by hairlines without zebra stripes. Numbers are right-aligned in `--font-zahl`. Line levels (decision 552): 1 px hairline between rows; a group row (`gruppen`) with a small muted title under a `--cw-line-strong` hairline; a subtotal tinted with `--cw-subtotal` under a `--cw-line-strong` hairline, in semibold; the result (`fusszeile`) under a 2 px rule in text colour, in semibold.
- **Dialogs and side panels**: `--cw-raised` with a fine border, rounded corners, a shadow and a Newsreader title.

The places, tabs and jump-mark patterns of the previous system stay unchanged. The sidebar holds places, tabs hold views of one area, and jump marks hold sections that are read together. Every tab and record is part of the address. Tables fit the width from 1280 px. Filters are chips (`FilterChips`, rounded, petrol when pressed).

## Components

All classes live in `packages/ui/src/styles/komponenten.css` with the prefix `cw-` and use tokens only. React components live in `packages/ui/src/komponenten`.

| Component | Class | Treatment |
|---|---|---|
| Seitenraster, Abschnitt, Randnotiz | `cw-seitenraster`, `cw-abschnitt`, `cw-randnotiz` | Page grid; each section is a framed area with a margin column. |
| Seitenkopf | `cw-seitenkopf` | Newsreader title at 400, measured height for sticky layers. |
| Karte, KartenRaster | `cw-karte`, `cw-kartenraster` | Framed area with a head bar and a Newsreader title. Nested cards become sub-sections. |
| Kennzahl, KennzahlenReihe | `cw-kennzahl`, `cw-kennzahlen` | Large Newsreader values, dividers between cells; framed on the ground, between hairlines inside an area. |
| Kennwerte | `cw-kennwerte` | Groups under a hairline, primary values in Newsreader. |
| Herkunft | `cw-herkunft` | Rule on top, steps with hairlines, result under a rule. |
| Hinweis | `cw-hinweis` | Accent stroke at the start, danger stroke for errors. No fill. |
| Feld, Auswahl, Textbereich, Schalter | `cw-feld`, `cw-schalter` | Lightly tinted fields with rounded borders and a round accent switch. |
| Button | `cw-button` | Primary petrol, secondary outlined, quiet underlined; 5 px radius. |
| Status | `cw-status` | Chip: dot plus label on the status tint (`--cw-*-tint`), radius `--r-s`. The word carries the meaning (decision 552). |
| Tabelle | `cw-tabelle` | Rule under the head, hairline rows, accent-tint hover, totals under a rule. |
| Tabs, UnterTabs | `cw-tabs`, `cw-untertabs` | Text-colour underline for the active tab. |
| NavLeiste | `cw-nav` | Plain group heads, mint marker and tinted fill for the active sidebar entry; collapsed entries carry `data-hinweis` for the instant hint. |
| Dialog, Seitenpanel | `cw-dialog` | Raised with rounded corners, border and shadow. |
| Menue, Popover, Trefferliste | `cw-menue`, `cw-popover`, `cw-trefferliste` | Raised, strong border, shadow. |
| FilterChips | `cw-filterchips` | Rounded, petrol when pressed. |
| Sprungmarken, SprungAbschnitt | `cw-sprungmarken` | Text marks; the current one is underlined. Sections open with a rule. |
| Detailbereich | `cw-detailbereich` | Hairline on the left and rule on top instead of a box. |
| Leer | `cw-leer` | Short explanation and next step, with a compact row variant. |
| Etikett | `cw-etikett` | Small sans label. |

## Do and avoid

| Do | Avoid |
|---|---|
| Put each block in an area; group inside it with hairlines | Loose text on the ground, a box inside a box |
| Keep areas on `--cw-bg` and the shell on `--cw-ground` | Tinted cards, side panels in another tone |
| Reserve depth for floating surfaces and the active area tile | Shadows on areas, buttons or rows |
| Use Newsreader for titles and large figures | Newsreader for body text, controls or table figures |
| Use `--font-zahl` with tabular figures for numbers | Monospace for figures |
| Use sentence case except for sidebar group headings | Uppercase body text |
| Use the accent for one active or highlighted thing at a time | Accent fills on large areas, several highlighted values |
| Give every status a dot, icon or word | Colour as the only signal |
| Use yellow for warnings | Orange in any role |
| Add a pair to `color.kontrast` for each new combination | Judging contrast by eye |

## Icons and motion

- Phosphor Light from `packages/ui/src/icons.tsx` (`<Name>Icon`, `currentColor`, decorative), 18 px in navigation, 16 px in buttons and menus. Icon buttons need an `aria-label`.
- 150 ms ease-out transitions for colour and opacity. Theme changes crossfade over 200 ms. `prefers-reduced-motion` disables both.

## Migration notes

All pages use Kontor. Use these rules when you change a page or add a new one:

1. **Blocks become areas.** Put each block in `Karte`, `app-karte` or `Abschnitt`. Move notes that explain a block into its area (as the first line or into the head), not above it on the ground.
2. **Long pages get `Seitenraster`.** Records and forms with several sections (company file, valuation sheet, fund master data, settings) should use `Abschnitt titel` and `Randnotiz`.
3. **Fields.** Remove local field borders and backgrounds and let `cw-feld__eingabe` decide. Use `cw-feld--kasten` only for the cases listed under Fields.
4. **Figures.** Use `var(--font-zahl)` with `tabular-nums`. Keep mono only for codes.
5. **Labels.** No `text-transform: uppercase` or letter spacing; use `beschriftung` or `klein`.
6. **Removed.** The switches `data-flaeche` and `data-navigation`, the `color.varianten` block, `r-m`, collapsible navigation groups and their stored state are gone.

---

Source: Carraway design system, version 0.6 ("Kontor"). `tokens.json` is the token source and components are in `packages/ui`.

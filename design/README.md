# Carraway design system: Bogen

Bogen ("sheet") treats a page as one sheet of paper. Structure comes from typography, rules and white space. Boxes are not used. The system has two themes, a white light theme and a near-black dark theme, and one petrol accent that fits the Carraway brand.

`tokens.json` is the source of truth. `pnpm --filter @carraway/ui tokens` generates `packages/ui/src/styles/tokens.css`. Components live in `packages/ui` and use only semantic tokens.

## Principles

- **One surface.** Application, sidebar, header and content share `--cw-bg`. Lines separate areas, and tone is not used for that.
- **Rules instead of boxes.** A section opens with a 1 px rule in text colour (`--cw-rule`). Rows and sub-sections are separated by a hairline (`--cw-line`). Cards are sections without a frame.
- **Serif for reading, sans for working.** Newsreader sets page titles, section titles and large figures. Inter Tight sets body text, controls, labels and table figures.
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
| Page | `--cw-bg` | none | Everything that is not floating: shell, context header, sections, tables, fields. |
| Section | `--cw-bg` | 1 px `--cw-rule` on top | `Karte`, `app-karte`, `Abschnitt`, metric row, `Herkunft`, table head and totals row. |
| Sub-section | `--cw-bg` | 1 px `--cw-line` on top | A card inside a card, groups in `Kennwerte`, an empty state, the following sections in a `Seitenraster`. |
| Floating | `--cw-raised` | `--cw-line-strong` border, or a 3 px `--cw-rule` top edge for dialogs, plus `--cw-schatten` | Dialog, side panel, menu, popover, result list, a lifted row while dragging. |

Rules:

1. Only floating surfaces get their own surface and the shadow. Nothing on the page casts a shadow.
2. A container never has a fill or a frame. If something needs grouping, give it a section or sub-section rule.
3. `--cw-surface-2` is for small elements: tracks of segments and switches, loading placeholders, inline code and counters. It is never used for a container.
4. A section inside a section becomes a sub-section automatically. `komponenten.css` turns any `cw-karte`, `app-karte` or `cw-ebene-karte` inside another one into a hairline sub-section.
5. Notices are a stroke, not a box. `Hinweis` and `Randnotiz` use a 2 px accent stroke at the start, or a danger stroke for errors.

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
| Field underline (`--cw-line-control`), 3:1 required | 4.75:1, lowest 3.94:1 on selected | 5.57:1, lowest 4.50:1 on selected |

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
| Active navigation | 2 px accent stroke on the left, text colour, icon in the accent |
| Focus | 2 px `--cw-focus` outline; fields: the underline becomes 2 px accent with a soft second line |
| Links | Underlined in text colour; quiet buttons underline in `--cw-line-control` |
| Checked controls | Checkbox, radio and switch in the accent |
| Highlighted metric | Value in the accent, one per row |
| Table row hover | `--cw-accent-tint`; the current row uses `--cw-selected` with a 2 px accent stroke |
| Charts | At most one highlighted series (`--cw-chart-2`) |

Primary buttons are inverted (text colour fill) and turn petrol on hover. Active tabs use a 2 px rule in text colour, not the accent.

### Tokens in both themes

Primitives (`--p-…`) are fixed palette values that only semantic tokens read. Components and pages use only semantic tokens (`--cw-…`). The earlier aliases `surface`, `field` and `primary-hover` are removed: use `bg` for surfaces and fields and `accent` for the primary button on hover.

| Token | Dark | Light | Role |
|---|---|---|---|
| `--cw-bg` | `#121212` (nacht-950) | `#FFFFFF` (weiss) | The one main surface: application, sidebar, header, context header, sections and tables. |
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
| `--cw-rule` | `#EDEDED` (nacht-100) | `#151515` (tinte-900) | Section rule in text colour: opens a section (`Karte`, `Abschnitt`, metric row, table head, totals row, dialog top edge). |
| `--cw-line-control` | `#8C8C8C` (nacht-450) | `#737372` (stein-500) | Underline of open fields and borders of controls, 3:1 on every surface. |
| `--cw-text` | `#EDEDED` (nacht-100) | `#151515` (tinte-900) | Text and titles. |
| `--cw-text-muted` | `#ABABAB` (nacht-300) | `#545453` (stein-700) | Secondary text, labels, table heads, inactive navigation. |
| `--cw-text-subtle` | `#969696` (nacht-400) | `#646463` (stein-600) | Hints, placeholders, counts. Still 4.5:1. |
| `--cw-text-disabled` | `#5E5E5E` (nacht-550) | `#A0A09F` (stein-300) | Disabled text (exempt from the contrast rule). |
| `--cw-accent` | `#70CCD2` (petrol-300) | `#0B6670` (petrol-650) | Petrol: active navigation stroke, links on hover, focus, checked controls, the one highlighted metric or series. |
| `--cw-accent-tint` | `rgba(112, 204, 210, 0.12)` | `rgba(11, 102, 112, 0.08)` | Row hover in tables, the next step in a checklist. |
| `--cw-on-accent` | `#121212` (nacht-950) | `#FFFFFF` (weiss) | Text and knobs on an accent fill (switch, completed step). |
| `--cw-focus` | `#70CCD2` (petrol-300) | `#0B6670` (petrol-650) | Focus ring and focused field underline. |
| `--cw-primary` | `#EDEDED` (nacht-100) | `#151515` (tinte-900) | Primary button fill (inverted). |
| `--cw-primary-hover` | `#70CCD2` (petrol-300) | `#0B6670` (petrol-650) | Primary button hover: petrol. |
| `--cw-on-primary` | `#121212` (nacht-950) | `#FFFFFF` (weiss) | Text on the primary button. |
| `--cw-inverse` | `#EDEDED` (nacht-100) | `#151515` (tinte-900) | Inverted tiles: pressed filter chip, current step, secondary button hover. |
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
| `beschriftung` | Inter Tight | 12 / 1.35 | 500 | Group heads in navigation and menus, sentence case, never uppercase |
| `zahl` | Inter Tight | 15 / 1.4 | 400 | Figures in tables, with tabular figures |
| `code` | IBM Plex Mono | 13 | 400 | Codes, hashes, API keys only |

- Each style generates `--fs-…`, `--lh-…` and `--fw-…`, and a class `.cw-t-<name>`.
- **Figures.** `--font-zahl` (Inter Tight) with `font-variant-numeric: tabular-nums` sets figures in tables, dates in lists, counters and deltas (`.cw-zahl`, `.cw-zahlen`). Newsreader figures in metrics use `lining-nums tabular-nums`. Monospace is no longer used for figures.
- **Fonts** are self-hosted as variable WOFF2 files with a Latin subset that includes German umlauts and ß (`packages/ui/src/schriften`, loaded by `styles/schriften.css`). Newsreader covers weights 200 to 800 (about 58 KB) and Inter Tight covers 100 to 900 (about 45 KB). The optical-size axis of Newsreader was left out because it more than doubles the file. IBM Plex Mono stays for code. All three use the SIL Open Font License 1.1. The licence texts sit next to the fonts.
- PDF reports and e-mails use their own fonts and are not part of this system.

## Dimensions and shapes

- Spacing grid: `s-0` 4 · `s-1` 8 · `s-1h` 12 · `s-2` 16 · `s-3` 24 · `s-4` 32 · `s-5` 40 · `s-6` 48 · `s-7` 64 · `s-8` 80. Inside components 8, between fields 12, between blocks 16 to 24, between sections 24 to 32.
- Radii: all component radii are 2 px (`r-s`). `r-voll` is only for dots, avatars, switch tracks and step markers.
- Heights: `h-xs` 28 · `h-s` 32 · `h-m` 40 · `h-l` 48 (header). Table row `zeile` 40, dense row `zeile-dicht` 32. On touch screens `h-xs` grows to 36 and `h-s` to 40. Hit areas are at least 24 × 24 px.
- Page: margin `seitenrand` 32 px (16 px on phones), margin column `randspalte` 200 px with a gap of 40 px (`randspalte-luecke`), reading width `lesebreite` 70ch. Sidebar 240 px, collapsed 56 px.
- **Shadow rule.** There is exactly one shadow colour (`--cw-schatten`), used only by floating surfaces: `0 8px 24px` for menus and popovers, `0 20px 40px` for dialogs, `0 2px 8px` for a dragged row.

## Fields

Fields are **open** by default: no fill, no frame, a 1 px underline in `--cw-line-control`, and a label above.

| State | Open field (default) | Boxed field |
|---|---|---|
| Rest | 1 px underline `--cw-line-control` | 1 px border `--cw-line-control`, 2 px radius |
| Hover | Underline in text colour | Border in text colour |
| Focus | Underline 2 px accent plus a soft 25 % accent line below | Border accent plus an inner accent ring |
| Error | Underline in danger, message below in danger | Border and inner ring in danger |
| Disabled | Dotted underline, text `--cw-text-disabled` | Dotted border |

Boxed fields are used where an open line is ambiguous: text areas (`mehrzeilig`), file inputs, fields inside tables, and anywhere inside `.cw-feld--kasten` or with `.cw-feld__eingabe--kasten`. Selects and date fields follow the same rules. The select arrow sits at the end of the line. Checkboxes and radios use the native control in the accent colour. The switch (`Schalter`) is a round track that fills with the accent when on.

Buttons: primary (inverted fill, petrol on hover), secondary (1 px text-colour border, inverts on hover), quiet (underlined text, no fill), icon (no border), destructive (danger).

## Page grid with a margin column

`Seitenraster` holds `Abschnitt` blocks one below the other. Each `Abschnitt` has a margin column (`rand`) and the content. The first section opens with the rule in text colour and every later one with a hairline. If the content would get narrower than about 60 % of the width, the margin column folds above the section. No media query is needed (flex-wrap "sidebar" pattern). Prose inside the content (`p`, lists, `.cw-lesetext`) is limited to `--lesebreite`, while tables and grids use the full width.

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
| `erster` | Use the section rule even outside `Seitenraster` or when not first. |

`Randnotiz` is a note with a 2 px accent stroke (`ton="fehler"` uses danger) and an optional quiet action below.

## Shell

- **Sidebar** on `--cw-bg` with a hairline to the content. Mark and toggle on top, then the fund selector (an open field), then grouped navigation. Group heads are small sans in sentence case. Entries are muted text that underlines on hover. The active entry is text colour with a 2 px accent stroke. The account sits at the bottom.
- **Header** 48 px with breadcrumbs, search as an underline field (Ctrl+K or ⌘K opens the search dialog), and follow-ups.
- **Context header** (`Seitenkopf`): a Newsreader title at weight 400 with status and details, as-of menu, main action and "⋯". It is sticky with a hairline below and measures its own height (`--kontextkopf-h`), so sticky tabs and jump marks below line up.
- **Metric row** (`KennzahlenReihe`) below the header: a section rule on top, a hairline below and thin dividers between cells. Values are large Newsreader figures and labels are small muted sans.
- **Tabs**: text tabs with 24 px gaps. The active tab has a 2 px underline in text colour. Counts are plain muted figures.
- **Tables**: head in small muted sans above a rule in text colour. Rows are separated by hairlines without zebra stripes. Numbers are right-aligned in `--font-zahl`. The totals row sits under a rule in text colour, in semibold.
- **Dialogs and side panels**: `--cw-raised` with a 3 px rule in text colour on top, the dialog shadow and a Newsreader title.

The places, tabs and jump-mark patterns of the previous system stay unchanged. The sidebar holds places, tabs hold views of one area, and jump marks hold sections that are read together. Every tab and record is part of the address. Tables fit the width from 1280 px. Filters are chips (`FilterChips`, square, inverted when pressed).

## Components

All classes live in `packages/ui/src/styles/komponenten.css` with the prefix `cw-` and use tokens only. React components live in `packages/ui/src/komponenten`.

| Component | Class | Bogen treatment |
|---|---|---|
| Seitenraster, Abschnitt, Randnotiz | `cw-seitenraster`, `cw-abschnitt`, `cw-randnotiz` | New. Page grid with margin column (see above). |
| Seitenkopf | `cw-seitenkopf` | Newsreader title at 400, measured height for sticky layers. |
| Karte, KartenRaster | `cw-karte`, `cw-kartenraster` | Section without frame: rule on top, Newsreader title. Nested cards become sub-sections. |
| Kennzahl, KennzahlenReihe | `cw-kennzahl`, `cw-kennzahlen` | Large Newsreader values, dividers between cells, no box. |
| Kennwerte | `cw-kennwerte` | Groups under a hairline, primary values in Newsreader. |
| Herkunft | `cw-herkunft` | Rule on top, steps with hairlines, result under a rule. |
| Hinweis | `cw-hinweis` | Accent stroke at the start, danger stroke for errors. No fill. |
| Feld, Auswahl, Textbereich, Schalter | `cw-feld`, `cw-schalter` | Open underline fields; boxed variant; round accent switch. |
| Button | `cw-button` | Primary inverted, secondary outlined, quiet underlined; 2 px radius. |
| Status | `cw-status` | Dot plus label. No pill. |
| Tabelle | `cw-tabelle` | Rule under the head, hairline rows, accent-tint hover, totals under a rule. |
| Tabs, UnterTabs | `cw-tabs`, `cw-untertabs` | Text-colour underline for the active tab. |
| NavLeiste | `cw-nav` | Accent stroke for the active entry, underline on hover. |
| Dialog, Seitenpanel | `cw-dialog` | Raised, 3 px rule on top, shadow. |
| Menue, Popover, Trefferliste | `cw-menue`, `cw-popover`, `cw-trefferliste` | Raised, strong border, shadow. |
| FilterChips | `cw-filterchips` | Square, inverted when pressed. |
| Sprungmarken, SprungAbschnitt | `cw-sprungmarken` | Text marks; the current one is underlined. Sections open with a rule. |
| Detailbereich | `cw-detailbereich` | Hairline on the left and rule on top instead of a box. |
| Leer | `cw-leer` | One line under a hairline. |
| Etikett | `cw-etikett` | Small sans label. |

## Do and avoid

| Do | Avoid |
|---|---|
| Group with a section rule or a hairline | Fills or frames around groups, a box inside a box |
| Keep everything non-floating on `--cw-bg` | Tinted cards, side panels in another tone |
| Use the shadow only for dialogs, menus and popovers | Shadows on cards, buttons or rows |
| Use Newsreader for titles and large figures | Newsreader for body text, controls or table figures |
| Use `--font-zahl` with tabular figures for numbers | Monospace for figures |
| Use sentence-case labels in sans | Uppercase or letter-spaced labels |
| Use the accent for one active or highlighted thing at a time | Accent fills on large areas, several highlighted values |
| Give every status a dot, icon or word | Colour as the only signal |
| Use yellow for warnings | Orange in any role |
| Add a pair to `color.kontrast` for each new combination | Judging contrast by eye |

## Icons and motion

- Phosphor Light from `packages/ui/src/icons.tsx` (`<Name>Icon`, `currentColor`, decorative), 18 px in navigation, 16 px in buttons and menus. Icon buttons need an `aria-label`.
- 150 ms ease-out transitions for colour and opacity. Theme changes crossfade over 200 ms. `prefers-reduced-motion` disables both.

## Migration notes

The migration to Bogen is done: all pages use the tokens and components above and no page reads the removed aliases. Use these rules when you change a page or add a new one:

1. **Boxes become sections.** Replace page-specific panels that have a card fill, padding and a radius with a section rule (`border-top: 1px solid var(--cw-rule)`) and no fill. Inside a section, use `--cw-line`.
2. **Long pages get `Seitenraster`.** Records and forms with several sections (company file, valuation sheet, fund master data, settings) should move section titles into `Abschnitt titel` and notices into `Randnotiz`.
3. **Fields.** Remove local field borders and backgrounds and let `cw-feld__eingabe` decide. Use `cw-feld--kasten` only for the cases listed under Fields.
4. **Figures.** Replace `font-family: var(--font-mono)` on figures with `var(--font-zahl)` and `tabular-nums`. Keep mono only for codes.
5. **Labels.** Remove `text-transform: uppercase` and letter spacing from labels and use `beschriftung` or `klein`.
6. **Radii.** `--r-s` is the only radius (2 px). `r-voll` is only for dots, avatars and tracks.
7. **Removed tokens.** `--cw-surface`, `--cw-field` and `--cw-primary-hover` no longer exist. Use `--cw-bg` and `--cw-accent`.
8. **Old font names.** Instrument Sans is gone from the application. E-mail templates and PDF reports keep their own fonts.

---

Source: Carraway design system, version 0.5 ("Bogen"). `tokens.json` is the token source and components are in `packages/ui`.

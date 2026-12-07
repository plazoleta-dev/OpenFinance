# OpenFinance redesign (December 2026)

Visual and UX reference for `apps/web` since the redesign (OF-1801 to OF-1820). It replaced the household prototype, now in [`../archive-hogar/`](../archive-hogar/index.html). What was built from it: [screenshots](../../screenshots/README.md).

Source canvas: <https://claude.ai/artifact/PqknXxpeZt38XAJ6Mimfic>

## Files

Each `*.dc.html` is one screen. They are design-canvas components: they need the canvas runtime (`support.js`) and **do not open on their own in a browser**. Read them as source: the markup carries every inline style (exact colours, spacing, sizes) and the `renderVals()` script at the bottom holds the demo data and the small bits of interaction.

| File | Screen | Replaces today |
| --- | --- | --- |
| `Sidebar.dc.html` | App shell: side navigation | Top bar + left menu |
| `Main.dc.html` | **Resumen** (Summary) | Este mes |
| `Movimientos.dc.html` | **Movimientos** (Transactions) | Movimientos |
| `Analisis.dc.html` | **Análisis** (Analysis) | ¿En qué gastamos? + Evolución |
| `Objetivos.dc.html` | **Objetivos y ahorro** (Goals and savings) | Ahorrar |
| `Importar.dc.html` | **Importar · Revisar** (Import · Review step) | Importar, step 2 |
| `Iconos.dc.html` | Icon set and category map | — |
| `canvas.json` | Canvas layout (ignore for implementation) | — |

Numbers are the demo household's. Exceptions, invented for the mock-up: the per-category monthly split in Análisis, the savings of the months not shown in the old screens and the preview rows in Importar.

## Information architecture

- Primary navigation: **Resumen · Movimientos · Análisis · Objetivos y ahorro**. Everything else lives under them or under *Configuración*.
- **Importar extracto** is the primary button of the side menu, not a tab.
- Side menu sections: household switcher (who is in it) → Importar → primary nav → *Cuentas* (each account with its icon) → *Configuración* (Categorías y reglas, Presupuestos, Exportar datos, Ajustes) → user + sign out at the bottom.
- The **Hogar / Solo mío** switch and the month stepper sit in each page header, top right.
- "¿En qué gastamos?" and "Evolución" merge into **Análisis**, with a period selector (3 / 6 / 12 months / custom).
- Features that exist today and are not drawn (rules, reports, net worth, cash flow, alerts, bank connection, extended household, API tokens…) keep working and get a place in this IA. They are not removed.

## Key UX decisions

- **Pending review is a task, not an alarm**: a quiet one-line bar with a button, and a "Por revisar" tab in Movimientos, instead of the orange banner on every screen.
- **Resumen**: 4 KPI cards (spent, income per person, savings, pending fixed charges), spending pace vs last month with a sentence explaining the difference, next charges, and **one table** of categories × budget × available × vs average (replaces the donut, the budgets block and "Lo que más ha cambiado").
- **Movimientos**: grouped by day with the daily total, category tile per row, multi-select with a bulk bar (assign category / mark reviewed), detail panel with the category suggestion and "always apply to this merchant" (creates the rule).
- **Objetivos**: status per goal ("En camino" / "Va con retraso" with the target marker on the bar), one primary action (Aportar) and the rest in a menu; ideas condensed to one line; working simulator; fixed charges table with price-change warnings.
- **Importar**: the review step shows detected bank/account/period and counts (new, categorised by rules, uncategorised, already imported) before confirming.
- Money always formatted `es-ES` with thousands separator and two decimals (`1.133,00 €`), tabular figures everywhere.

## Tokens (light)

| Token | Value | Use |
| --- | --- | --- |
| bg | `#F6F7F9` | Page |
| surface | `#FFFFFF` | Cards, sidebar |
| border | `#E4E7EC` | Card borders; rows `#F0F2F5` |
| text | `#101828` | Primary text |
| text-2 | `#344054` | Secondary text |
| muted | `#5B6576` | Labels, captions (≥ 4.5:1 on white) |
| accent | `#0F766E` | Primary button, links, active nav (`#E6F2F0` bg, `#0B5C55` text) |
| pos | `#067647` / soft `#ECFDF3` | Income, savings, "on track" |
| neg | `#B42318` | Over average, worst month |
| warn | `#B54708` / soft `#FEF0E1` | Pending review, delayed goal |
| track | `#EEF0F3` | Progress bar tracks, segmented control |

Dark mode is not drawn: derive it from the same tokens, keeping the existing dark palette in `src/index.css` as the starting point and re-checking contrast (`styles/contrast.test.ts`).

Radius: cards 14 px, buttons and inputs 8–10 px, tiles 9 px (32 px) or 11 px (40 px). Card padding 18–20 px; page gutter 40 px; content max-width 1160 px.

## Typography

Inter 400/500/600/700. Page title 26/700 (−0.02em), section title 16/600, KPI value 28/700, body 14, captions 12–13. `font-variant-numeric: tabular-nums` on every amount.

## Icons

[Material Symbols Rounded](https://fonts.google.com/icons) (Apache-2.0), weight 400: outline by default, **filled** for the active nav item and inside tiles. Sizes 18 / 20 / 24 px. Category tiles: tinted background + darker icon colour.

| Category | Icon | Tile bg | Icon colour | Chart colour |
| --- | --- | --- | --- | --- |
| Vivienda | `home` | `#E1EFEE` | `#115E59` | `#115E59` |
| Supermercado | `shopping_cart` | `#DDF4F0` | `#0E7C6E` | `#2DB3A0` |
| Restaurantes | `restaurant` | `#FDF0DC` | `#B45309` | `#F2A541` |
| Transporte | `directions_car` | `#E4EAFB` | `#3B5BC7` | `#5B7BE0` |
| Luz, agua, gas e internet | `bolt` | `#FEF7D6` | `#A16207` | `#A78BFA` |
| Hogar | `chair` | `#FCE9DF` | `#C2410C` | `#E5793B` |
| Salud y deporte | `fitness_center` | `#EEE8FD` | `#6D28D9` | `#A78BFA` |
| Suscripciones | `subscriptions` | `#EEF1F5` | `#475569` | `#64748B` |
| Viajes | `flight` | `#E0F2FE` | `#0369A1` | — |
| Ocio | `local_activity` | `#FCE7F3` | `#BE185D` | — |
| Ropa | `checkroom` | `#F3E8FF` | `#7E22CE` | — |
| Otros / Resto | `category` | `#EEF1F5` | `#475569` | `#CBD5E1` |
| Sin categoría | `help` | `#FFF1E3` | `#B54708` | `#DC6803` |
| Hucha | `savings` | `#E4EAFB` | `#3B5BC7` | — |
| Aportación | `payments` | `#E7F8EF` | `#067647` | — |

Navigation: Resumen `space_dashboard`, Movimientos `receipt_long`, Análisis `query_stats`, Objetivos `savings`, Importar `upload_file`, Categorías y reglas `sell`, Presupuestos `request_quote`, Exportar `download`, Ajustes `settings`, cuenta `account_balance`. The full list with names is in `Iconos.dc.html`.

**Self-hosted (ADR-0007):** the prototypes load Inter and the icon font from Google Fonts only for the mock-up. The app must not call any CDN: bundle Inter locally and use only the icons it needs as inline SVG (for example `@material-symbols/svg-400`).

## Where the app departs from the canvas

Decided while building it (details in the roadmap, Phase 18):

- **Chart colours in light mode.** The colours of the table above that did not reach 3:1 against white (amber, yellow, mint, green, orange, sky, violet, purple, gray, and the positive, previous, reference and rest marks) are darkened just enough to reach it, keeping their hue: for example Restaurantes `#F2A541` → `#BF8233`. The values in `apps/web/src/index.css` are the ones in force; `styles/contrast.test.ts` checks them (OF-1818).
- **Dark mode** is derived from these tokens, keeping the slate surfaces of the earlier dark palette; negative amounts stay red as in light (OF-1818).
- **Touch targets** are 44 px on phones and touch screens, a little larger than drawn (OF-1819).
- **Category suggestion** speaks of the same merchant («otros 2 movimientos de Ferretería Pepe»), not of a kind of shop («de ferreterías»): the API has no merchant types, and the suggestion only counts what you can see (OF-1821).
- **Screens that were not drawn** (Configuración, Ajustes, Reparto y viajes, Asistente, Resumen de la semana, Mis cambios, login) follow the same components: page header, cards with a titled head, KPI cards, status chips, tables and empty states (OF-1816, OF-1817).


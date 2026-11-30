# Design system — 한지 & 먹 (Hanji & Ink)

A letter written on hanji: warm fibrous paper, ink-black text, and a single
vermilion seal colour (인주). Users are mostly in their 60s–70s, so legibility
and large targets come before decoration.

Tokens live in two places:

- `src/template.html` — raw values as RGB channels (light + dark).
- `src/tailwind.css` — `@theme` names the components use.

**Rule:** components use only the token names below. No `text-[NNpx]`, hex
colours or one-off radii.

## Color

| Token | Tailwind | Use | Light | Dark | Contrast on paper |
| --- | --- | --- | --- | --- | --- |
| `--paper` | `bg-paper` | page, inset fields | `#F6F1E7` | `#1A1714` | — |
| `--sheet` | `bg-sheet` | cards, inputs | `#FFFCF5` | `#24201B` | — |
| `--ink` | `text-ink` `bg-ink` | headings, primary button | `#1F1A16` | `#F2EADF` | 15.3 / 15.0 |
| `--ink-2` | `text-ink-2` | body text | `#3E352D` | `#D6CCBE` | 10.7 / 11.3 |
| `--ink-3` | `text-ink-3` | hints, meta | `#6B5F53` | `#A89B8B` | 5.5 / 6.6 |
| `--rule` | `border-rule` | card edges, dividers (decorative) | `#D9CDB8` | `#403830` | — |
| `--rule-strong` | `border-rule-strong` | input / button / option borders | `#8C7D69` | `#7D6F60` | ≥3.3 (non-text) |
| `--seal` | `bg-seal` `border-seal` | selection, focus, progress | `#A63A2A` | `#E8816E` | 5.7 / 6.6 |
| `--seal-ink` | `text-seal-ink` | accent text (section names, links) | `#922F20` | `#F09A88` | 7.0 / 8.2 |
| — | `bg-seal-wash` | selected chip / option fill | seal @ 10% | seal @ 10% | — |
| `--on-ink` | `text-on-ink` | text on ink / seal fills | paper | paper | 15+ |

Seal is the only accent. Never use it for large fills except the stamp,
progress bar and checked indicators.

## Typography

- **Titles** `font-page` — Nanum Myeongjo 700/800 (brush-like serif).
- **Everything else** `font-sans` — Noto Sans KR 400/600/700.
- `word-break: keep-all` everywhere; headings `text-wrap: balance`.

| Token | Size / line-height | Use |
| --- | --- | --- |
| `text-caption` | 15 / 1.6 | helper text, meta (smallest allowed) |
| `text-label` | 16 / 1.6 | group labels |
| `text-body` | 18 / 1.75 | body, buttons, options |
| `text-field` | 19 / 1.7 | what the user types |
| `text-h3` | 21 / 1.4 | card titles |
| `text-h2` | 26–30 fluid / 1.35 | screen question / title |
| masthead h1 | 34–50 fluid | page title only |

## Shape & depth

| Token | Value | Use |
| --- | --- | --- |
| `rounded-control` | 12px | inputs, options, template cards |
| `rounded-card` | 18px | cards / sections |
| `rounded-full` | pill | buttons, chips, progress |
| `shadow-sheet` | hairline + soft drop | cards resting on paper |
| `shadow-press` | 2px ink underside | primary button (flattens on press) |

## Components (recipes in `ResumeCoach.tsx`)

| Recipe | Variant | Notes |
| --- | --- | --- |
| `primaryBtn` | ink pill, 56px | one per screen; lifts on hover, presses down on tap; disabled = 40% |
| `secondaryBtn` | outlined pill, 52px | all other actions; hover turns border + text seal |
| `primaryBtnSm` / `secondaryBtnSm` | 52px | inside inline cards (template fill) |
| `field` | input / textarea | 2px `rule-strong`; focus = seal border + 4px seal/15 ring |
| Chip | pill, 48px, `aria-pressed` | selected = seal border + `bg-seal-wash` + ✓ |
| Option row | 56px, radio / checkbox role | selected = seal border + wash + filled seal indicator |
| Probe callout | sheet with 4px seal left rule | "follow-up question" context |
| `.seal-stamp` | 76px rotated stamp | finished-draft screen only, `aria-hidden`, stamps in once |

## Accessibility

- All text pairs meet WCAG AA in both themes (numbers above).
- Focus: 3px seal outline, 3px offset, on every focusable element.
- Touch targets ≥48px (primary ≥56px).
- `prefers-reduced-motion` disables all transitions and the stamp animation.
- Paper grain is a fixed, `pointer-events: none` layer at 5% opacity — it never sits under text at a level that changes contrast.

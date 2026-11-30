# UI/UX and design system

Goal: a premium, production-grade fitness app (think the polish of Strava, Nike Run Club, Whoop) that stays light and fast on mid-range Android phones. Calm, confident, athletic. Content first, chrome minimal. Dark-first; the light theme must be equally polished. Mobile only (Capacitor WebView, portrait, one-handed use). Never touch `web/`.

## Principles
1. One purpose per screen: one hero element (usually a big number or the map), one primary action.
2. Thumb zone: primary actions in the bottom third; top bar only for title, back and one secondary action.
3. Glanceable: during a run, numbers readable at arm's length while moving.
4. Show, don't explain: icons plus short labels; rules explained in one line where needed.
5. Every state designed: loading (skeleton), empty (what + next step), error (what happened + how to fix + retry), offline, permission denied, success.
6. Consistency over novelty: same component, spacing and motion everywhere.
7. Light weight: CSS only, SVG icons, no heavy libraries, no large images.

## Foundations (use the existing tokens in mobile/src/ui/ui.css; add, don't rename)
- Colour tokens: keep the existing token NAMES in mobile/src/ui/ui.css; only the values change to the palette below. Theme = dark default, light via prefers-color-scheme overrides. Never hardcode hex in components.
- Accent discipline: pine green is the single brand accent. It marks ONLY the primary action, the active tab, key live metrics and "my territory", under ~10% of any screen. Clay is a secondary signal for attention/danger only. Everything else is warm neutral. No glow, no gradients (flat fills only), no neon.
- Semantic colours always paired with icon or text, never colour alone. Map: mine = pine, others = dusty slate blue, cooldown = ochre, restricted = clay with hatch, flagged = ochre, error = clay.
- Typography (design pass 2026-11-29): Barlow for body and labels (400/600), Barlow Condensed for display (600/700), bundled locally (@fontsource, latin subset, used weights only). Scale: display 40/32 (`--fs-display-1/2`, Condensed 700), title 24/20 (`--fs-title-1/2`), body 16/14 (`--fs-body`, `--fs-body-2`), caption 12 (never below). All sizes are rem so the phone's font size applies; display and title are capped near 130% with `min(rem, px)`; body and caption are never capped. The one hero figure per screen uses `--fs-hero` (a number only). Buttons are Barlow 600 16. Old names (`--fs-large-title`, `--fs-title`, `--fs-headline`, `--fs-small`, `--fs-display`) alias the scale. Tabular numerals for numbers.
- Page titles: page `h1` is display 32 (display 40 when a Hero has no figure); the header bar title fades in only after the h1 scrolls away. Sentence case everywhere, no tracked uppercase labels.
- Hero: one per screen, the `Hero` primitive (h1 + optional figure, label, lead, aside). Home, Run summary, Stats/Records, Season, Recap, Goals, Gear (and the gear item sheet via `HeroFigure`), Team territory and Profile use it.
- Spacing: 4 8 12 16 20 24 32 40 48 64 (`--sp-1..16`). Screen padding 16-20, section gap 24, card padding 16, list row min height 56.
- Radius: 8 chips (`--r-chip`), 12 inputs and buttons (`--r-control`), 16 cards (`--r-card`), 24 sheets and dialogs (`--r-sheet`); pill only for counts, switches and the tab indicator. `--r-sm/md/lg/xl` alias these.
- Focus: one focus ring everywhere, 3 px `--focus` (ochre) with 2 px offset, so it never disappears on pine buttons.
- Elevation: `--surface` (page) < `--raised` (cards, sections, inputs) < `--raised-2` (sheets, dialogs, toasts). Dark steps through Mist with no shadow, no glow: every raised surface is exactly one step above what is behind it, because cards, sections and sheets re-declare `--raised`/`--raised-2` for their children (an input or card inside a card or section is Mist 2; anything inside a sheet or dialog is Mist 3). Light uses `--shadow-raised` (1 px y, 2 px blur, 4% ink) on cards, sections, lists and tiles; sheets keep `--shadow-raised-2`. `--surface-raised-2`/`--surface-raised` are the old names of raised/raised-2.
- Reachability: the screen's primary action sits at the bottom edge in an `ActionBar` (rendered after the page section). Home (Start run, map), Workout (Start run), Run idle (Start a run), Run summary (Done), Recap and Season (Share), Goals, Gear, Challenge (Join), Interval list and builder, Planned routes, Profile and Privacy (Save). Community and Settings have no single primary action: inline form buttons stay with their fields and destructive actions stay last.
- Media screens: splash and welcome are photographic and always dark; wrap them in `.theme-media` (re-declares the dark tokens) instead of hardcoding colours.
- Icons: single set in `mobile/src/ui/icons.jsx`, 24 px grid, 1.75 px stroke, currentColor, aria-hidden with a text label. No emoji as icons.
- Safe areas: use --safe-top/--safe-bottom everywhere; tab bar and sticky CTAs sit above the gesture bar.

## Palette (proposed values; T01 verifies contrast with a script and may nudge a hex, never the roles)
Concept: "Clay & Pine", an outdoor, earthy, human palette from the owner's own website, not a tech-neon palette. Warm off-black and warm paper instead of pure black/white.

| Token | Dark (default) | Light |
| --- | --- | --- |
| --bg | #12110F | #F3EEE4 |
| --surface-raised-2 (cards) | #1A1816 | #FBF8F1 |
| --surface-raised (sheets) | #22201D | #FFFFFF |
| --line / --line-strong | rgba(241,236,226,.10 / .20) | rgba(31,36,33,.14 / .28) |
| --fill-1..5 | rgba(241,236,226,.03 .045 .05 .07 .09) | rgba(31,36,33,.035 .05 .06 .08 .10) |
| --text / --text-2 / --text-3 | #F1ECE2 / #B5AEA0 / #8D877B | #1F2421 / #454B45 / #5A5F58 |
| --accent (rgb) pine | #6FB59A (111,181,154) | #1F5A46 (31,90,70) |
| --accent-bright | #8CCBB1 | #2A7358 |
| --on-accent | #0E1713 | #F6F2E9 |
| --warn ochre | #E0B454 | #8A5F12 |
| danger clay (--danger-rgb) | #E58A72 (229,138,114) | #B8452A (184,69,42) |
| map: mine / others / cooldown | pine / #6F86A6 / #E0B454 | pine / #4F6480 / #B7822A |
| --cream | #EDE4D3 (hero text on dark) | body background (`--bg`) |
| --mist-1 / -2 / -3 | #2A2420 raised / #322A26 raised-2 / #3A3230 pressed | (light: #FBF8F1 / #FFFFFF + shadow) |
| --ember / --ember-text | #AC5540 fill, #D98C74 text | #9E4530 (both) |

Design pass 2026-11-29 values: dark `--text-3` #A19B8F (polish pass 2026-11-30; 4.5:1 on every Mist step up to Mist 3), light `--bg` cream #EDE4D3, light `--warn` #7F570F. Ember marks records, personal bests and season results only, never a button (the palette guard fails any button rule that reads it). `npm run check` verifies every pair in both themes.

Looks to avoid because they read as AI-generated: neon lime/cyan/purple on black, blue-to-purple gradients, glow shadows, glassmorphism cards, rainbow charts, emoji icons, generic stock-style rounded-card grids, centred hero + three feature cards layouts. Use real hierarchy, restrained colour, condensed athletic numerals and warm neutrals instead.

### Banned colours (hard rule, owner decision 2026-11-26)
No neon or "volt" colours anywhere in `mobile/`: no lime/chartreuse (hue about 65-120 degrees with saturation above 60% and lightness above 45%, e.g. #c5fd53, #b5ff14, #a6e84c, #ccff00), no electric cyan, no hot magenta, no purple-to-blue gradients. These read as AI-generated. The website in `web/` still uses #b5ff14 and is left as is (a teammate owns it); the app must not copy it. All colours come from the palette tokens above. `npm run check:palette --prefix mobile` (task T19) fails the build if a banned hue appears in mobile/src or android resources.

## Components (build/extend in mobile/src/ui; each has all states + tests)
- Button: primary (accent fill), secondary (fill + line), ghost, danger (`destructive` is the old name). Height 52 / 48 for `sm`, radius 12, presses down 2 px, light haptic on primary only, loading keeps width, disabled has reason text when not obvious.
- Input: 52 px, label above (not placeholder-only), helper/error line, clear/show buttons 44 px, correct inputmode/autocomplete, error shown on blur and submit, keeps value on failure.
- Card: surface-raised, line border, r-lg, 16 padding; tappable cards have pressed state.
- List row: 56+ px, leading icon/avatar, title + secondary, trailing value/chevron, divider inset.
- Stat tile: caption label, tabular number (display/title), unit in --text-3, optional delta chip.
- Chips/segmented control/tabs: chips 48 px radius 8, selected = accent-dim + accent text + check; SegmentedControl (view switch) 48 px segments, selected = raised surface + hairline; Tabs (sections of one screen) are a real tablist with a pine underline and arrow-key support.
- Progress: one primitive, bar or ring, role=progressbar, transform-only fill; tones accent, warn, danger, ember. Stat = big number + label (StatRow groups them).
- Section: grouped list = small label above a raised surface with inset dividers; `plain` = headline + open content (charts, feeds, badge grids). Never nest cards inside a card.
- Lists never repeat primary buttons: row actions (Follow, Remove, Revoke) are secondary or ghost, size sm.
- Bottom tab bar: 5 tabs (Home, Workout, Community, Settings, You), icon + 12 px label, active = pine icon on an accent-dim pill + full-ink label, unread count on Home, hit area >= 48.
- Bottom sheet: grabber, drag-to-dismiss, scrim, focus trap, max 85% height, slides up (surface-enter).
- Celebration takeover (`celebrate/Cinematic.jsx`): full screen on `--bg` with an accent (hexes) or Ember (personal best, season) glow, Condensed hero figure, Share (primary, focused first), Close (ghost), "Tap anywhere to close". The personal-best ribbon is the one place uppercase is allowed (CSS `text-transform`, the text itself stays sentence case for screen readers). Shares the Sheet/Dialog overlay rules through `useOverlay`.
- Dialog: only for destructive/irreversible confirmations; sheet otherwise. Both always show a Close button and close with system back, Escape and a backdrop tap. Toast: top-safe, auto-dismiss 4 s, one at a time, never blocks.
- Skeleton: matches the final layout, subtle shimmer (06). Empty state: `EmptyState art=…` with one of eleven illustrations (`ui/illustrations.jsx`: runs, friends, teams, goals, gear, challenges, notifications, records, history, search, offline), one line what, one line why, one action; 96 px, 56 px beside the text when `compact`. Illustrations are flat 2-colour line art on a 120 grid (Pine + `--illo-2`: Cream in dark, Clay in light), aria-hidden, built from the icon paths so they cost under 1 kB. Every EmptyState must name its art (a test enforces it). Error state: icon, plain sentence, Retry; a connection failure (or `navigator.onLine === false`) adds the shared offline illustration unless `compact` (errors nested inside a section).
- Banner: offline / syncing / limited GPS, sticky below top bar, calm colours.

## Screen blueprints
- Welcome/Auth: brand mark, one-line promise, "Continue with Google" (official styling, see mobile/src/ui/README for the Google button spec) then email; short forms, inline validation, password strength hint, clear errors.
- Home: greeting + today status, primary "Start run" card (hero), territory snapshot (hexes held, +gained this week), weekly distance mini-chart, feed/recent activity, unread bell. Max 4 sections above the fold ordering by value.
- Workout / live recorder: map or dark canvas, GIANT distance, then time and pace; start, pause/resume, finish (hold-to-finish ~1 s with progress ring to avoid accidents); GPS quality chip; "waiting for signal" and low-storage states; screen stays readable in sunlight (high contrast). Controls in thumb zone.
- Run summary: hero "+N hexes" count-up, stat grid (distance, time, pace, captured/taken/lost), route on map, badges earned, share button; flagged/rejected runs explain why kindly and what to do.
- Map: full-bleed map, floating recenter + layers/legend chips, hex layers colour-coded, tap hex -> sheet (owner if allowed, since when, cooldown); zoom hint under zoom 15 ("Zoom in to see territory").
- Community: segmented (Leaderboard | Teams | Runners), period chips, rank rows with avatar, you-row pinned; team card with join code for members; feed items compact.
- Stats: period chips, simple SVG bar chart, records list, achievements grid with locked/unlocked states.
- Notifications: grouped by day, unread accent dot, swipe/tap to read, read-all in header.
- Profile (You): avatar, name, stats row, privacy summary, badges. Settings: grouped lists (Account, Privacy & data with Sounds and haptics: Celebration sounds and Haptic feedback switches, both on by default, App), destructive actions last and separated.

## Microcopy
Short, active, human, second person. Verbs on buttons ("Start run", "Save changes"). Errors: what happened + what to do ("Couldn't reach the server. Check your connection and try again."). No jargon (say "territory" or "area", not "H3 cell"), no blame, no exclamation spam, no emoji in system text. Units follow user setting; default km and min/km. Numbers localised, tabular.

## Accessibility
Contrast >= 4.5:1 text, 3:1 UI (check both themes; `npm run check` composites translucent fills such as chips, badges, notices and danger buttons over each surface); touch targets >= 48 px (`--touch`); every control has an accessible name; logical focus order (top to bottom, left to right; no positive tabindex or CSS reordering) with a "Skip to {primary action}" link as the first stop after the Hero; visible focus ring; dialogs/sheets trap and restore focus; `prefers-reduced-motion` honoured (06); never rely on colour alone; screen-reader announcements for sync/GPS state changes.
- Dynamic Type (polish pass 2026-11-30): the Android font scale reaches CSS as the root font size, not WebView text zoom. MainActivity pins `textZoom` to 100 and exposes `TerritoryDisplay.fontScale()`; an inline script in `index.html` sets `html { font-size: scale × 100% }` before first paint (clamped 0.8–3). Text zoom multiplied every final font size, so the display/title caps and the hero cap never applied on a phone. Screens must work at 1.0, 1.3 and 2.0: body text scales fully, titles stop near 130%, tab-bar labels stop at 14 px and never split a word, segmented controls wrap to a second row, chip rows scroll. `src/a11y/dynamic-type.test.jsx` renders every route at 200% with the real stylesheets.

## Anti-patterns (reject in review)
Mock or sample data; dead buttons; neon glow, stacked gradients, glassmorphism everywhere (backdrop-filter only on tab bar/sheets, with solid fallback); more than one primary button; text under 12 px; placeholder-as-label; spinners where skeletons fit; modal for non-destructive tasks; hard-coded colours/px outside tokens; screens that need the manual to understand; layouts that break at 360 px or in light theme.

## Theme
The app follows the phone's light/dark setting (DayNight Android theme, `prefers-color-scheme`). Settings > Appearance offers System (default), Light and Dark, stored in localStorage (`tr.theme`). `platform/theme.js` and an inline script in `index.html` set `data-theme` on `<html>` before first paint; CSS reads `:root[data-theme="light"]`. Android auto-inversion stays off (EDGE_CASES UI-04). Both themes stay complete in CSS.

## Definition of done for any UI work
Both themes, 360 and 412 px widths, font scale 1.3, all states, reduced motion, tests updated, lint + build green, docs updated (this file and mobile/src/ui/README.md).

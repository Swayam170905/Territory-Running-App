# Territory Run UI foundation

Android / React / Capacitor. The auth controller, encrypted vault and API client
stay authoritative; this library adds no endpoints, permissions, recording
features or schema. Design intent lives in `docs/ai/05-ui-ux-design.md` and
motion/performance in `docs/ai/06-animation-and-performance.md`; this file
records what the code actually does. Component upgrades are tracked as T02-T03
in `docs/ai/08-tasks.md`.

## Tokens ("Clay & Pine")

All tokens are declared once in `src/styles.css` (`:root`, dark default; light
via `:root[data-theme="light"]` overrides of the same names). Components in `ui.css`
only read them; never hardcode colour or spacing in a component.

| Group | Tokens |
| --- | --- |
| Surface / elevation | `--bg` = `--surface` #12110F / cream #EDE4D3; `--raised` (cards, sections, inputs) Mist #2A2420 / #FBF8F1; `--raised-2` (sheets, dialogs, toasts) Mist #322A26 / #FFFFFF; `--raised-pressed`; `--shadow-raised`, `--shadow-raised-2` (none on dark cards, subtle in light). Old names `--surface-raised-2` = raised, `--surface-raised` = raised-2. `--line`, `--line-strong`, `--fill-1..5`, `--scrim` |
| Named palette | Clay (`--danger`), Pine (`--accent`), Ember (`--ember`, `--ember-text`, `--ember-dim`, `--ember-ring`: records, PBs and season results only, never a button), Cream (`--cream`, `--hero-ink`), Mist (`--mist-1..3`) |
| Ink | `--text`, `--text-2`, `--text-3` (warm off-white / charcoal) |
| Accent | pine `--accent` #6FB59A / #1F5A46, `--accent-bright`, `--accent-dim`, `--accent-ring`, `--on-accent`. Only the primary action, active tab, key live metrics and "my territory" |
| Signal | ochre `--warn`; clay `--danger`, `--danger-text`, `--danger-dim` |
| Map | `--map-mine` (pine), `--map-other` (slate), `--map-cooldown` (ochre), `--map-restricted` (clay), `--map-me-dot`, `--map-bg`; JS reads them through `mapColor()` in `src/map/hexes.js` |
| Media | `--media-*`, `--on-media*`; `.theme-media` (and the welcome shell) re-declare the dark token set so splash/welcome stay dark and legible in light theme |
| Spacing | `--sp-1..16`: 4, 8, 12, 16, 20, 24, 32, 40, 48, 64 |
| Radius | `--r-chip` 8, `--r-control` 12 (buttons, inputs), `--r-card` 16, `--r-sheet` 24, `--r-pill` (counts, switches, tab indicator); `--r-sm/md/lg/xl` alias them |
| Layout | `--gutter` 20 (16 under 350 px), `--header-h` 56, `--touch` 48 (minimum target), `--focus` (ochre, one focus ring everywhere) |
| Type | `--fs-display-1/2` 40/32, `--fs-title-1/2` 24/20 (all capped near 130%), `--fs-body` 16, `--fs-body-2` 14, `--fs-caption` 12, `--fs-hero` (the one hero figure), with `--lh-*`; `--font-display` (Condensed), `--font-body`. Old names alias the scale |
| Motion | `motion.css`: `--dur-1..5` 120/180/240/320/480 ms (0 under reduced motion), `--ease-standard/decelerate/accelerate`; `--motion-*`, `--ease-enter/exit` are aliases |
| Haptics | `haptics.js`: `HAPTICS` light/medium/success/warning/thwump, `haptic(kind)`; silent when Settings > Sounds and haptics > Haptic feedback is off (`feedback-prefs.js`) |

Flat fills only: no gradients, glow or neon; elevation comes from borders and
surface tint, with shadow only on sheets, dialogs and toasts. Semantic colour is
always paired with an icon or text. Google's sign-in button keeps Google's own
white theme (`--google-*`), unaltered G and Google Sans label subset
(`src/assets/google/`).

Run `npm run check` after changing any colour: the contrast guard checks text pairs at
4.5:1 and map/UI pairs at 3:1 on both themes (tokens resolve through var() chains), and the
palette guard checks the named earth tokens and fails any button rule that reads Ember.

## Typography

Barlow (400, 600; body) and Barlow Condensed (600, 700; headings and big stat
numbers), bundled from `@fontsource` in `src/main.jsx`, latin subset, only the
weights used. There is no runtime font request; system fonts are the fallback.
Use `font-variant-numeric: tabular-nums` for numbers. Never go below 12 px
(`--fs-caption`); layouts must survive OS font scale 1.3.

Hierarchy: page `h1` is a Condensed 700 large title; the header bar title stays
hidden until the h1 scrolls away (always shown on the map, never on tab roots).
`h2` is Barlow 600 20/24, labels and section titles are Barlow 600 14/20.
Sentence case everywhere: no uppercase tracked eyebrows or labels. Hero figures
(Home hexes held, live distance, "+N hexes") use Condensed 700 at display size.

## Components and states

Import from `./index.jsx`; mount UIProvider once above the app shell. Native
back calls closeTopOverlay before navigating or exiting. Decorative SVGs are
hidden from accessibility; every icon-only control has a text name.

| Component | Example | States / contract |
| --- | --- | --- |
| Button | `<Button onClick={save}>Save</Button>` | primary (default), secondary, ghost, danger (aliases quiet, destructive); `size="sm"` (48 px), `block`; disabled (+ `reason`), loading keeps width; `to` for links; presses down 2 px; light haptic on primary only |
| TextField | `<TextField label="Email" name="email" type="email"/>` | label, help, inline error (`error` prop, or `validate(value)` on blur), `clearable` 44 px clear button, focus, password eye, live new-password length hint; native uncontrolled values; reset restores masking |
| Switch | `<Switch label="Share route shapes" name="shareRouteShapes"/>` | native checkbox with switch role; checked, unchecked, focus, disabled; works with FormData |
| SelectField | `<SelectField label="Interval workout" value={id} onChange={…} options={[{value:'',label:'None'}]} help="…"/>` | native select (TalkBack friendly), 52 px, label above, chevron, optional help line; same border/focus as inputs |
| SegmentedControl | `<SegmentedControl label="Period" options={['Week','Month']} value={v} onChange={set}/>` | view switch; selected = raised surface + hairline; 48 px segments, radius 8 on a radius-12 track |
| Tabs / Tab / TabPanel | `<Tabs id="stats" label="Stats sections" tabs={[{value,label}]} value={t} onChange={set}/><TabPanel id="stats" value={t}>…</TabPanel>` | role=tablist; roving tabindex; ArrowLeft/Right, Home, End; pine underline on the selected tab |
| Card | `<Card onClick={open}>…</Card>` | `elevation` raised (default), raised-2, flat; radius 16; `to`/`onClick` makes it pressable |
| Hero / HeroFigure | `<Hero title="Gear" tone="accent" value="700" unit="km" label="on Pegasus" aside={…} lead="…" large={false}>…</Hero>` | the one Condensed hero per screen: h1 (display 40 alone, 32 with a figure), figure at `--fs-hero`, tone ink/accent/ember (ember = records and seasons); `count` counts up; `HeroFigure` alone for sheets and async figures |
| Stat / StatRow | `<StatRow label="This week"><Stat value="+3" label="Gained"/></StatRow>` | big number + label outside a grid; `tone`, `size="lg"`, `unit`, `count` |
| Progress | `<Progress value={3} max={4} label="Weekly runs"/>` / `variant="ring"` | role=progressbar 0–100 with clamping; tones accent/warn/danger/ember; transform-only fill; ring takes centre children |
| ActionBar | `<><section>…</section><ActionBar note="Unsaved changes"><Button>Save</Button></ActionBar></>` | primary action at the bottom edge: rests on the bottom of a short page, sticks above the tab bar on a long one; `note` string (status) or node |
| StatGrid / StatTile | `<StatGrid><StatTile label="Distance" value="5.2" unit="km" delta="+0.4" tone="accent"/></StatGrid>` | caption label, tabular number, unit, delta chip; one column under 340 px |
| Banner | `<Banner tone="offline" action="Retry" onAction={r}>…</Banner>` | sticky calm strip; tones info/offline/syncing/warn/error (error = alert) |
| Chip | `<Chip selected>Clay</Chip>` | pressed selection (accent-dim + check), focus, disabled; radius 8, 48 px high. Wrap filter groups in `.chip-row` (edge-to-edge horizontal scroll; wraps inside sections/sheets) |
| ListRow | `<ListRow to="/you/privacy" label="Privacy" subtitle="…" value="Only me"/>` | 56 px+, link/button, `icon`/`leading` node, `subtitle`, `value`/`trailing`, chevron unless `chevron={false}` |
| Section | `<Section title="Account">rows</Section>` / `<Section plain title="This week" aside="4 km">…</Section>` | default: small label above a raised list surface, rows bleed to the edge with inset dividers. `plain`: headline title, no surface, for content blocks (charts, feeds, badge grids). `aside`: short text right of the title |
| Sheet | `<Sheet title="Choose your hex" onClose={close}>…</Sheet>` | scrim, 220ms entrance, close button, Escape/system back, focus trap/restore; grabber with drag-to-dismiss (transform only, closes past 96 px), max 85% height |
| useOverlay | `useOverlay(panelRef, onClose)` | the overlay rules Sheet and Dialog use (back stack, inert app, focus in and out, Tab trap, Escape); for custom full-screen layers such as the celebration takeover |
| Dialog | `<Dialog title="Discard?" onClose={close}>…</Dialog>` | accessible title and modal role; always a visible Close button; closes with back, Escape and a backdrop tap; same focus rules |
| Toast | `<Success>Profile saved.</Success>` | one app-level message, replacement rather than stacking, dismiss, 4s lifetime; no success banner |
| InlineNotice | `<InlineNotice error action="Retry" onAction={retry}>Offline.</InlineNotice>` | one compact message, optional action/dismiss; wraps important text instead of truncating; no thick border |
| Skeleton | `<Skeleton shape="row" lines={3} label="Loading…"/>` | shapes lines/row/card/stat (tile grid) matching the final layout; opacity-only shimmer, static under reduced motion; accessible label |
| EmptyState | `<EmptyState art="runs" title="Room to run">…</EmptyState>` | what + why + optional action (secondary unless it is the screen's only action); `art` is required in the app (runs, friends, teams, goals, gear, challenges, notifications, records, history, search, offline); `compact` drops the card and shows the art at 56 px beside the text, for use inside a hero or section |
| ErrorState | `<ErrorState title="Stats unavailable" onRetry={reload}>Cannot connect.</ErrorState>` | optional title, plain failure, Retry when `onRetry` given; a connection failure shows the offline illustration (`offline` forces it, `compact` hides it inside sections); existing screens retain “Try again” wording |
| Illustration | `<Illustration name="gear" size={96}/>` or `<NoGearArt/>` | decorative 120-grid line art from `illustrations.jsx`; Pine + `--illo-2`; aria-hidden |
| Avatar | `<Avatar id={2} color="#1F5A46"/>` | generated hex, decorative; picker buttons provide the name and pressed state |
| Screen | `<Screen title="Privacy" onBack={back} bottom={tabs}>…</Screen>` | fixed header, own scroll area, scroll hairline, safe insets, optional bottom content |
| TabBar | `<TabBar tabs={TABS} active="/you"/>` | five labelled 60 px destinations; active = pine icon on an accent-dim pill + full-ink label; unread count on Home; blurred only where `backdrop-filter` exists |
| RunStats | `<RunStats distance time pace variant="compact"/>` | live: giant high-contrast distance then time/pace; compact: three columns on a card (summary, detail) |
| Icon | `<Icon name="back"/>` | back, chevron, close, check, eye, eye-off, settings, home, user, warning, search, shoe, filter, cloud, medal and more (see `icons.jsx`); own code SVGs; the paths are shared with the illustrations |

Motion tokens and keyframes live in `motion.css` (`--dur-1..5` 120/180/240/320/480 ms;
standard `(.2,0,0,1)`, decelerate `(.05,.7,.1,1)`, accelerate `(.3,0,.8,.15)`).
Press = fill change + 2 px move; forward/back content moves
12 px over 200 ms; tab switches crossfade (150 ms); dialogs scale from .96;
claim tiles rise with a 60 ms stagger; the hold-to-finish ring fills in 1 s.
Nothing loops except skeleton shimmer and the busy spinner. Under
`prefers-reduced-motion` all animation, transition and press scaling are removed.

## Platform and state ownership

- Core SystemBars, not @capacitor/status-bar, owns system/IME window insets.
  `viewport-fit=cover` and its matching startup hint prevent the clipped header.
  CSS uses the injected safe variable OR env() fallback, never their sum.
  Older WebViews receive native padding and zero CSS insets from Capacitor.
- Transparent status/navigation bars and dark icons on API26+, without a
  navigation contrast scrim. Explicit AndroidX bar styles avoid its default
  API26–28 scrim. API24–25 cannot display dark navigation icons, so those
  versions retain a deep-pine system navigation background for white icons.
  The tab bar background extends under the navigation area; only its controls
  are inset. Sheets also consume bottom/cutout insets. No double keyboard resize:
  Keyboard.resizeOnFullScreen and manual keyboard-height subtraction are absent.
- The approved light theme, force-dark opt-out and portrait lock live in the
  native app. Existing debug-only mixed-content support and all permissions stay.
- Keyboard events reveal focused fields. Content scrolls independently; the form
  submit stays sticky while typing. Editor action footers stick as a whole,
  keeping Bio’s Done button inside the resized viewport. Inputs and explicitly copyable values remain
  selectable; chrome has no selection/callout/tap highlight, zoom or overscroll.
- Safe signed-in pages cache only in process memory. Scroll and unsaved profile
  choices survive tab/back navigation; cache clears on account change/logout.
  Password/delete forms and action-token screens are not cached. Native back
  closes a modal first, pops a nested route, and exits at a tab root. Cold links
  use the parent route instead of looping through old protected history.
- Success is one toast. Landing errors have one slot above the actions. A clean
  login has no saved-data banner. PendingNotice reads actual encrypted counts,
  is dismissible, explains recovery, and offers Retry on read failure. New
  recording sources must implement countAll() as well as the per-owner count()
  if they retain unsent data while signed out; the encrypted journal does both.
- API requests retain the existing 15s bound, single-flight refresh and replay
  guards. Loading uses skeletons; failures keep entered values and offer retry.
  No controller, token store, Google adapter or authorization layer is duplicated.

## Checks

From `mobile/`: `npm test`, `npm run lint`, `npm run build`, `npm run check:bundle`,
`npm run check:contrast`. Native assets: `npm run assets:generate` / `assets:check`.
Device checks and before/after performance are recorded in `mobile/README.md`.

Motion helpers (`motion.jsx`): `CountUp`/`useCountUp` (hero values only), `HoldButton` (hold-to-finish ring, `onComplete`), `.stagger` (set `--i` per child) and `.pop-in` classes.

## Social (mobile/src/social)
`KudosButton` (optimistic, rolls back), `CommentsSheet`, `ReportSheet` (reasons SPAM, HARASSMENT, INAPPROPRIATE, CHEATING, OTHER), `EditRunRow`/`EditRunSheet` (optional, never gates saving), `RouteThumb` (flat SVG, only when the server sends a route), `BlockedPage` (/you/privacy/blocked), `RequestsPage` (/community/requests). Every list has loading, empty, error and offline states (`useOnline`).

## Wider-gap screens (2026-11-29)
Run start sheet options (`runs/options.jsx`), Run screen pace chip, interval step panel and live-loss banner (`runs/live-effects.jsx`, `runs/run-extras.css`),
interval list/builder (`workouts/`), planned routes and map plan mode (`routes/`, `map/`), season cards (`seasons/`, reuse RecapCard), team territory
(`pages/team-territory-page.jsx`), Settings > Integrations (`health/pages.jsx`). Each has loading, empty, error and offline states and 48 px targets.

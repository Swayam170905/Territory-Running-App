# Animation, feedback and performance

Rule: motion explains change and gives feedback; it never decorates or delays. Everything must hold 60 fps on a 4 GB mid-range Android. CSS only (transform and opacity). No animation libraries (no framer-motion, GSAP, Lottie) without owner approval.

## Tokens (mobile/src/ui/motion.css, extend there)
Durations `--dur-1..5` = 120 / 180 / 240 / 320 / 480 ms (press; fade and tab; content, dialog, banner; sheet and hero entrance; largest single move). Easings `--ease-standard` (.2,0,0,1), `--ease-decelerate` (.05,.7,.1,1, entering), `--ease-accelerate` (.3,0,.8,.15, leaving); `--ease-enter/exit` and `--motion-*` are old aliases. Under reduced motion every `--dur-*` is 0 ms, so token-based motion is instant. Literal times remain only for loops (spinner, shimmer), the 1 s hold ring and the one-shot badge ring (<= 1200 ms). Exit faster than enter.

## Catalogue (what to build)
- Screen transitions: forward slide 12 px + fade, back reverse (existing screen-forward/back); tab switch = crossfade only, no slide.
- Press feedback: buttons move down 2 px (cards and segments 1 px) + fill change over `--dur-1`; no scaling, no ripple libraries.
- Bottom sheet: translateY(100%) -> 0 with scrim fade; drag follows finger; spring-like settle via ease-enter.
- Lists: first-load stagger max 6 items x 30 ms; later updates no animation. Skeleton shimmer 1.2 s linear, opacity-only gradient on a pseudo element, paused when offscreen.
- Numbers: count-up for hero values (run result hexes, weekly distance) 600-800 ms with tabular nums; live run numbers update without animation (no jitter).
- Territory moments: claimed hexes fade in on the map (hex-fill 300 ms, staggered by distance up to 400 ms total); "+N hexes" pops with a small scale 0.9->1 and settles; lost-hex notice is calm (no alarm motion).
- Badge earned: one-shot celebration (icon scale + soft ring pulse, <= 1.2 s), shown once per event, skippable by tap, plus light haptic. No confetti libraries.
- Signature moments (cinematics pass 2026-11-29, `mobile/src/celebrate/`): three full-screen takeovers whose sequence runs 3 s and then holds its end state until dismissed (tap anywhere outside the buttons, Close, Escape, system back), each shown once per phone (`tr.celebrations.seen`), Share focused first, one announcement for screen readers. Hex capture on Run summary (route thumbnail, hexes 120 ms apart for the first 30 then the rest snap in, "+N hexes" counts up, whoosh, light haptic on the first hex and medium at the end; zero hexes = no takeover). Personal best (a record the run beat, never a first: ribbon drops in, Ember figure, chime, success haptic). Season end (newest unseen SEASON_ENDED notification on app open: badge card with rank and territory held, swell, success haptic). Celebration code and the sound engine are lazy chunks loaded only when a moment fires.
- Live overtake pulse: when the live-loss banner fires, a hex mini-map under it marks the lost cell in Ember, three soft pulses in 1.2 s, one `thwump` haptic, never a sound.
- Buttons: loading = inline spinner (CSS rotate) keeping width; success tick fades in 150 ms.
- Hold-to-finish control: conic progress ring fills in 1 s; releasing early reverses 150 ms.
- Offline/sync banner: slide down 200 ms, auto-hide after reconnect.
- Pull-to-refresh only where data refreshes server-side (Home, Community, History); native-feeling resistance, spinner under 400 ms feedback.

## Reduced motion
Under `prefers-reduced-motion: reduce`: remove translate/scale, keep opacity fades <= 150 ms, no count-up (show final value), no shimmer (static tint), no stagger. Celebration takeovers show their end state at once with no sound; the overtake cell shows Ember without pulsing.

## Haptics
`mobile/src/ui/haptics.js`: tokens `light`, `medium`, `success`, `warning`, `thwump` (overtake pulse) (`HAPTICS`) and one util `haptic(kind)` wrapping `navigator.vibrate`; a silent no-op without vibration support, under reduced motion and on failure. The manifest declares `android.permission.VIBRATE` (a test guards it). Every haptic is also off when Settings > Sounds and haptics > Haptic feedback is off (`ui/feedback-prefs.js`). Primary Button gives `light`; hold-to-finish, goal reached and new records give `success`. Never on scroll or taps in lists.

## Sound
Three bundled cues, `mobile/public/sounds/{whoosh,chime,swell}.wav` (16 kHz mono 16-bit PCM, each < 24 000 bytes and < 1 s), synthesised by `mobile/scripts/build-sounds.mjs` on every build (`prebuild`; maths documented at the top of the script). `celebrate/sound.js` plays them through one AudioContext, only for the three moments, and never when Celebration sounds is off, under reduced motion, while a run records, or while other media is playing (`navigator.mediaSession.playbackState`, the only Do Not Disturb hint the web has). No music, no stock sounds.

## Performance budgets
- Mobile main JS <= 100 kB gzip (was ~92 kB); each route chunk <= 40 kB gzip; Leaflet and h3-js load only on /map and run detail (lazy); CSS <= 30 kB gzip; fonts <= 80 kB total (bundled Barlow and Barlow Condensed, only used weights, latin subset).
- Cold start to interactive <= 2.5 s on mid-range Android; route transitions < 100 ms to first paint (skeleton first).
- Images: SVG or WebP, sized to display, `loading="lazy"` below the fold; avatars max 256 px; no layout shift (reserve space).
- Lists over 100 rows: paginate (cursor) or window; never render hundreds of DOM nodes.
- Animate only transform/opacity; avoid animating box-shadow, filter, backdrop-filter, width/height, top/left. `will-change` only during an active animation. backdrop-filter limited to tab bar and sheets with solid fallback.
- Network: batch requests, cache with short TTL (map boxes 30 s), debounce inputs 300-400 ms, no polling faster than 60 s (notifications), pause polling when app hidden, retry with backoff, show cached data first.
- Battery: GPS sampling adaptive (existing native recorder), no timers or listeners when screen hidden, stop map location watch off the map screen.
- React: memoise heavy list items, stable keys, no state in context that updates every second (isolate live run timer), split big components, avoid re-rendering the map on every GPS tick (throttle to 1 Hz).
- Measure before and after: record bundle sizes (`npm run build` output) in the task notes.

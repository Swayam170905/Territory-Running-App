# Wider gap analysis (apps beyond Strava)

Checked Nov 2026, sources: Strava, Nike Run Club, Garmin Connect, Runkeeper, MapMyRun, Zombies Run!, Run An Empire, Ingress, Pokemon Go, INTVL (TikTok viral 2024, direct competitor), KYRO (South Korea, direct competitor), Captivate, Stride.

Our edge is the territory game. Everything below is weighed against that: double down on territory depth, meet the basic running-app bar, and skip genre creep.

## 1. Where competing TERRITORY games beat us
Direct competitors on the same mechanic.

| From | What they do | Our gap |
|---|---|---|
| INTVL, KYRO | Live takeovers: see rivals claim hexes in real time on the map | We send HEX_LOST after the fact. No live overlay. |
| Run An Empire | Era progression (Stone Age to Modern) earned by playing | We have seasons but no persistent progression. |
| Run An Empire, KYRO | Castles/landmarks: pick a point as your base; it is harder to take | We have none. Every hex is equal. |
| KYRO, Pokemon Go | Team vs team warfare: a team controls an area, not just a person | Our teams share leaderboards but do not own territory together. |
| Run An Empire | Custom banner/empire look | We have avatars only. |
| Run An Empire (user complaint) | Out-and-back runs only count once | We likely have the same issue (confirm). |
| INTVL | Monthly contest with real prizes | We have seasons that end without rewards. |

## 2. Where mainstream running apps beat us
Features any serious runner expects.

| From | What they do | Our gap |
|---|---|---|
| Nike Run Club | Guided coached audio runs | None. We have voice cues for splits only. |
| Nike Run Club, Garmin | Training plans (5K, 10K, half, full) | None. |
| Strava, Garmin | Interval and tempo workouts (templates) | None. |
| Strava, Garmin | Pace targets and zones live during a run | None. |
| MapMyRun, Strava | Route planner: draw a route, follow it with turn-by-turn | None. |
| Garmin, Strava | Health sync (Google Health Connect, Apple Health) | None. |
| Strava, Garmin | Wear OS / Apple Watch companion app | None. |
| Strava | Beacon: live location to a chosen contact during a run | None. Comments cover social but not safety. |
| Strava, Nike Run Club | Group runs: schedule and invite | None. |
| Nike Run Club | Audio cheers sent by friends during a run | None. |

## 3. Safety and legal, needed before public launch
| Item | Why | Our status |
|---|---|---|
| Live Beacon to one trusted contact | Safety; Play Store encourages it | Missing |
| Emergency contact and crash-detection fallback | Night runs | Missing |
| Privacy policy page in the app | Required | Reachable in settings |
| Report or block that works and is reviewed | Required for UGC on Play | Built; no admin UI |

## 4. Retention and onboarding
| From | What they do | Our gap |
|---|---|---|
| Duolingo pattern | Daily streaks with a specific reward | We show the streak but give nothing for it. |
| Pokemon Go | First-time tutorial that walks you through the mechanic | We have a short explainer but no demo run. |
| Strava | "Your year in sport" shareable cards | BUILT (Recap). |
| Nike Run Club | Pace-feel and effort-based challenges | BUILT (perceived effort). |

## 5. Suggested build order (Opus pass)
P1 territory depth (our moat):
1. Live overtake pings while running: a bottom banner "You just lost 2 hexes in Jayanagar" with a tap to the map (push and in-app, respects preferences).
2. Out-and-back fix: an H3 cell counts if crossed in either direction on the same run; confirm the current logic.
3. Season end with a tiny reward: a badge card for top-N on each leaderboard, a shareable season-ended image, no money.
4. Team territory: a team "owns" a hex when any member captured it this season; team-vs-team leaderboard by hexes.

P1 running basics (credibility):
5. Interval workout: a simple builder (repeats of time-based or distance-based bursts with recovery) and a Workout tab entry; voice cues that already exist read the step changes.
6. Pace target during a run: set a target pace range, voice cue when out of range.
7. Google Health Connect sync (read and write): workouts go to Health Connect; steps and distance can be read for cross-check. Android only, no Firebase.
8. Route planner on the map: draw a route with taps, save it, see it ghosted on the live map during a run. No turn-by-turn yet.

P2 safety:
9. Beacon: during a live run, push a short-lived web link to one contact in the user's phone contacts (deep-link URL only; no server contact store, no SMS; the link reveals current position polled from the server until the run ends).
10. Emergency contact in Settings, with a one-tap "I need help" during a run that opens the phone dialer prefilled.

P2 retention:
11. Era progression: lifetime hex count unlocks an era (Settler, Scout, Captain, Pioneer, Dominant). Show on profile. No gameplay change.
12. Streak rewards: a small cosmetic badge for every 7 days of streak. Visible in Profile.

Skip for now: watch apps, training plans, group runs, coached audio, route navigation turn-by-turn, custom banners. They are big and off the territory core.

## 5a. P1 status (built on feat/pre-launch, 2026-11-29; details in WIDER_GAP_REPORT.md)
All eight P1 items are built, with no schema change. Health Connect is write only, which deviates from item 7's "read and write": steps and distance are not read for a cross-check (see report).
Dependency log: no new npm or Gradle dependency was added. Health Connect uses an app-owned Capacitor plugin
(`HealthConnectPlugin.java`) over the Android 14+ framework API `android.health.connect`. `@capgo/capacitor-health@8.13.0`
was evaluated and rejected: it has no workout-write call and its manifest declares about 49 health permissions.
Cost: Android 13 and older cannot sync (the switch explains why). The Jetpack `androidx.health.connect:connect-client`
library would cover Android 9-13 via the Health Connect app; adding it needs owner approval (Kotlin coroutines bridge).

## 6. Already built this month (do not rebuild)
Social (kudos, comments, follow requests, blocks, reports), notification settings and push, goals, challenges (admin-created), gear, home-area privacy, records timeline, streaks, recap cards, team activity feed and totals, route previews, map tile configurable, auto-pause and voice cues and keep-screen-on, pre-launch bug fixes, and the eight P1 items in 5a.

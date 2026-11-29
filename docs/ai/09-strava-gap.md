# Strava gap analysis (mobile app only; web/ is out of scope)

Purpose: what Strava does that this app does not yet, what Strava does better in UI, and what to build first. Our edge is territory: never trade it for generic fitness parity. Strava facts are from public sources and Strava's own help pages, checked Nov 2026; Strava changes often, so recheck before building a copy of any flow.

Legend: HAVE = built. NEW-SCHEMA = needs the 30-table schema changed, so owner approval first (see 02-database.md). PUSH = needs Firebase.

## 1. What we already have (do not rebuild)
GPS run recording with pause/resume and recovery; splits, records, history with filters, stats chart; badges and achievements; follows, feed, search, leaderboards (hexes, distance, runs); teams; privacy levels (public/followers/private), export, delete; in-app notifications; share run; light/dark/system theme.

## 2. Missing features, by priority

### P1: make a run feel complete (build next)
| # | Feature | Why | Schema |
|---|---|---|---|
| 1 | Kudos (one-tap) on feed runs | Strava's core loop; cheapest social feature | NEW-SCHEMA |
| 2 | Comments on runs | Conversation, return visits | NEW-SCHEMA |
| 3 | Edit run after saving: title, description, effort feel (1-10), visibility | Strava's post-run save screen; ours has no naming | existing columns may suffice: check |
| 4 | Auto-pause when stopped (BUILT, off by default; native, 20 s) | Runners at crossings; expected in every tracker | none (client) |
| 5 | Audio cues each km (BUILT, off by default; WebView speech, needs the screen on) | Phone stays in pocket | none (client) |
| 6 | Live splits and lap marker while recording (BUILT, off by default) | Strava added live splits and live laps | none (client) |
| 7 | Keep-screen-on option (BUILT, on by default); lock-screen/notification controls already exist | Long runs, battery | none (client) |
| 8 | Privacy zones: hide start/end near home on shared maps | Strava's most-copied safety feature; we only hide hex cells | NEW-SCHEMA or client-side trim |
| 9 | Notification preferences (per type, quiet hours) | Stops uninstalls | NEW-SCHEMA |
| 10 | Push notifications (hex lost, kudos, follower) | Territory games live on "you were overtaken" | PUSH + NEW-SCHEMA (device tokens) |

### P2: retention
| # | Feature | Schema |
|---|---|---|
| 11 | Goals (weekly distance, runs, hexes), progress ring on Home | NEW-SCHEMA |
| 12 | Challenges (monthly distance, hex count), badges as rewards | NEW-SCHEMA |
| 13 | Clubs (Strava) mapped onto our existing Teams: add team feed, team goal, team chat-lite | partly existing |
| 14 | Weekly and yearly recap shareable cards ("Year in Sport" style, ours: hexes owned) | none (derive) |
| 15 | Gear: shoes with mileage and retire alert | NEW-SCHEMA |
| 16 | Personal records timeline (5K, 10K, longest, fastest km) with "new PR" moment | none (derive) |
| 17 | Relative effort / training load score and weekly trend | none (derive); keep simple |
| 18 | Streaks (days with a run) | none (derive) |

### P3: discovery and depth
| # | Feature | Schema |
|---|---|---|
| 19 | Segments and leaderboards on named stretches (Strava keeps full ones behind the paywall) | NEW-SCHEMA; heavy: later |
| 20 | Routes: save a route, suggested loops, navigate with the live map | NEW-SCHEMA; heavy |
| 21 | Personal heatmap of where you have run | none (derive) |
| 22 | Offline map tiles for a chosen area | none (client), storage cost |
| 23 | Photos on a run | NEW-SCHEMA + storage |
| 24 | Other activity types (walk, hike, ride) | affects claim rules: decide first |
| 25 | Wearables and device sync (Garmin, Health Connect, Strava import) | big; later |
| 26 | Beacon: live location to a chosen contact | NEW-SCHEMA + privacy review |

### Skip on purpose
Subscription and paywall; AI route builders; bike-specific analytics; Strava Live Segments on head units; training plans. They add weight without helping the territory loop.

## 3. Where Strava's UI is better: copy the idea, not the look
1. Record screen: stats and map in one view, one big button, sport switch in one place. Ours should show map plus 3 stats, with pause and finish reachable one-handed at the bottom.
2. Feed card: map thumbnail, three key stats, kudos and comment row right on the card. Our cards need the route thumbnail and the hexes won as the hero.
3. Run detail: map first, then stats, splits, then social. Splits as bars with pace colouring, not a plain table.
4. Post-run save screen: title, how it felt, visibility, one Save. Fast, optional, never blocks saving.
5. You tab: one place for stats, records, achievements and saved things. Ours spreads these over Stats, You and Settings.
6. Maps tab: exploration in one place. Ours should merge map, nearby territory and leaderboard shortcut.
7. Year in Sport: bold shareable cards. Do the same with territory numbers.
8. Privacy: per-activity visibility chooser and privacy zones are visible in the flow, not buried in Settings.

## 4. Where we should stay ahead
Territory capture result after each run, hex detail sheet, "who owns this" on the map, cooldown timers, team territory. Keep these as the hero of Home and Summary.

## 5. Suggested order
1. P1 items 4 to 7 (client only, no approval needed), plus 3 if columns exist.
2. Schema proposal covering kudos, comments, goals, challenges, gear, notification prefs, device tokens, privacy zones (task T14). Owner approves, then T15.
3. P1 items 1, 2, 8, 9, then 10 once Firebase is set up.
4. P2 in order 11, 14, 16, 18, 12.
5. P3 only after real users ask.

# RERAISE Advent 2026 campaign preset

This document records the owner-reviewable campaign bundled into the Advent admin page. Deploying the code does not change the live campaign. An admin must deliberately approve and apply the preset in `/admin/advent/2026`.

## Calendar

The nine doors are scheduled for 22–30 December 2026 and use the existing Europe/Moscow midnight opening rule.

| Date | Prepared content | Confirmed club schedule |
|---|---|---|
| 22 | Personal Wrapped 2026 | 19:00 FREE-ROLL, `ad621c49-ee9a-4cae-ad96-0c48d14d9bf4` |
| 23 | Classic holiday gift | 19:00 CLASSIC, `63639482-f75a-4686-8d3d-d2edaf073ca6` |
| 24 | Crazy Pineapple gift | 19:00 CRAZY PINEAPPLE, `e3aaa515-8fad-4cf8-8df6-3594ef878746` |
| 25 | Christmas Boss Bounty gift | 19:00 CHRISTMAS BOSS BOUNTY, `d8b74b99-99b3-4b35-9b74-18ae7e4793cb` |
| 26 | RERAISE Main Event gift | 18:00 RERAISE MAIN EVENT, `dea56456-e898-4d8e-9cfe-3abed72448f3` |
| 27 | Win the Button gift | 17:00 WIN THE BUTTON, `4580fb07-685c-4289-89fb-a13ba0b96b0b` |
| 28 | Club gift | No tournament appears in the supplied production schedule |
| 29 | Club gift | No tournament appears in the supplied production schedule |
| 30 | Holiday finale and memorial trophy | No tournament appears in the supplied production schedule |

Gift claims are not bound to any tournament. All tournament rewards (5,000/10,000 chips, first entry, re-entry and add-on) remain disabled. The currently visible schedule has no confirmed starting-stack or re-entry values, so no bonus is safe to bind to an event. This preset does not modify tournament configuration, entry costs, rating or tournament Ledger.

## Random pool and limits

Each open gift door can create at most one claim per player. Existing server-side weighted random selection and per-gift issue caps choose at most one of the ordinary club rewards below. The choice is stored as an immutable claim; reopening returns the same result. When the material pool or daily budget is exhausted, the existing digital fallback provides a free surprise with no redemption cost.

| Gift | Weight | Per-day issue cap | Planning cost cap per issue | Terms |
|---|---:|---:|---:|---|
| Tea | 28 | 1 | 100 ₽ | One club tea; claim code; use within 30 days |
| Coffee | 18 | 1 | 150 ₽ | One club coffee; claim code; use within 30 days |
| Non-alcoholic drink | 18 | 1 | 100 ₽ | One available club soft drink; claim code; use within 30 days |
| Bar discount 10% | 18 | 1 | 200 ₽ | One bill; cap 200 ₽; excludes alcohol/promotional items; 30 days |
| Bar discount 20% | 12 | 1 | 300 ₽ | One bill; cap 300 ₽; excludes alcohol/promotional items; 30 days |
| Bar discount 30% | 6 | 1 | 500 ₽ | One bill; cap 500 ₽; excludes alcohol/promotional items; 30 days |

The weights sum to 100. At most six material rewards can be issued on a date because each category is capped at one issue. Their combined planning cap is 1,350 ₽ per date × eight gift dates (23–30) = 10,800 ₽. These values are proposed planning estimates, not verified purchase costs or approved financial commitments. Applying the preset is the owner's explicit approval of these limits. The digital surprise is zero-cost and has no redemption obligation.

## Artwork catalog

All illustrations are original local SVG artwork in the emerald-and-gold RERAISE theme and fit within square `object-contain` cards:

- 5,000 and 10,000 chip rewards;
- first entry, re-entry and add-on;
- tea, coffee and soft drink;
- 10%, 20% and 30% bar discounts;
- digital surprise;
- 2026 memorial trophy.

## Safe apply behavior

The admin action is protected by the existing admin role check and appends an audit event. It serializes against claims using the existing `app_settings` row lock. It turns on the campaign and installs/publishes the preset on untouched draft days. Already-published days and days with claims retain their existing configuration. Existing claims, codes, publication state and audit history are not rewritten. No production settings are changed merely by deploying this code.


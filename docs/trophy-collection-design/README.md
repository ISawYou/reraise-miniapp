# Trophy collection design preview

This is a static, local-only prototype. It is not imported by the Next.js application and adds no production route. Every player name, count, event title, date, place, and championship result is synthetic.

## Open the prototypes

Open `index.html` in a browser with network access for the tournament artwork reference thumbnails, then select a screen with the query string:

- `index.html?screen=profile` — profile placement beside the existing achievements entry.
- `index.html?screen=collection` — complete gallery of all 14 format medals, synthetic earned/locked counts, and a distinct championship trophy.
- `index.html?screen=detail&format=bounty` — Bounty victory history; `classic` and `phoenix` show their own example histories as well.
- `index.html?screen=concepts` — large previews of Classic, Bounty, and Phoenix, actual tournament art references, earned/locked comparisons, and the separate championship trophy.

See the [complete asset manifest](ASSET_MANIFEST.md), [tournament artwork source inventory](ARTWORK_INVENTORY.md), and [implementation plan](IMPLEMENTATION_PLAN.md). The browser captures below show the local prototype rendered at a measured 390 × 844 CSS-pixel mobile viewport. They are not screenshots of live player routes.

## Mobile review captures

**Profile placement** — trophy collection sits alongside the existing achievements entry and recent results.

![Synthetic profile placement, 390 px](screenshots/profile-placement-390.png)

**Collection overview** — separate championship distinction, first three original medal concepts, and all 14 format counters.

![Synthetic collection overview, 390 px](screenshots/collection-overview-390.png)

**Complete collection gallery** — all 14 format medals, visible earned/locked treatments, and victory counts.

![All trophy formats, 390 px](screenshots/collection-gallery-390.png)

**Victory history** — individual synthetic Bounty event names, dates, and placements.

![Synthetic Bounty history, 390 px](screenshots/bounty-history-390.png)

**Locked format detail** — Qualification Final’s medal stays recognizable with zero victories.

![Locked Qualification Final detail, 390 px](screenshots/locked-qualification-final-390.png)

**Large medal previews** — volumetric Classic, Bounty, and Phoenix awards; source artwork is shown separately as identity reference.

![Medal concept board, 390 px](screenshots/medal-concepts-390.png)

**Earned and locked states** — the same concepts at interface scale with an earned treatment and a dimmed, locked state.

![Earned and locked medal states, 390 px](screenshots/concept-states-390.png)

**Championship concept** — a standalone trophy with its own hierarchy above the format medals.

![Championship trophy concept, 390 px](screenshots/championship-concept-390.png)

The viewport, document width, page height, captured scroll offset, image load status, and browser version are recorded in [`screenshots/browser-qa.json`](screenshots/browser-qa.json). All eight captures and all 14 format-detail routes measured a 390 px document width; every medal loaded and no horizontal overflow was observed.

## Recreate the mobile captures

From the repository root, with a recent Node.js and Google Chrome installed, run `node docs/trophy-collection-design/capture-screenshots.mjs`. It starts a disposable loopback file server and headless Chrome with 390 × 844 device emulation, captures the eight preview screens, checks all 14 format-detail routes and writes browser measurements to `screenshots/`, then shuts down. Set `CHROME_BIN` if Chrome is installed at a different path. Tournament art thumbnails in the concept board are loaded from their public RERAISE URLs; all player and event data remains synthetic. The transparent PNG renders are generated concept artwork, not production-ready awarding assets.

# Trophy collection design preview

This is a static, local-only prototype. It is not imported by the Next.js application and adds no production route. Every player name, count, event title, date, place, and championship result is synthetic.

## Open the prototypes

Open `index.html` in a browser with network access for the three tiny source-art reference thumbnails, then select a screen with the query string:

- `index.html?screen=profile` — profile placement beside the existing achievements entry.
- `index.html?screen=collection` — collection, all 14 format counts, three initial medal concepts, and a distinct championship marker.
- `index.html?screen=detail&format=bounty` — Bounty victory history; `classic` and `phoenix` show their own example histories as well.
- `index.html?screen=concepts` — three large ordinary medal concepts plus the separate championship trophy, actual tournament art references, and earned/locked comparisons.

For the source resolution table, see [`ARTWORK_INVENTORY.md`](ARTWORK_INVENTORY.md). Only three ordinary format medals and one championship trophy are designed in this round; the collection’s other formats remain without proposed medal artwork. The browser captures below show the prototype rendered at a measured 390 × 844 CSS-pixel mobile viewport. They are local prototype screens, not screenshots of live player routes.

## Mobile review captures

**Profile placement** — trophy collection sits alongside the existing achievements entry and recent results.

![Synthetic profile placement, 390 px](screenshots/profile-placement-390.png)

**Collection overview** — separate championship distinction, first three original medal concepts, and all 14 format counters.

![Synthetic collection overview, 390 px](screenshots/collection-overview-390.png)

**All format rows** — lower portion of the collection with every format and victory count visible.

![Synthetic format list, 390 px](screenshots/collection-formats-390.png)

**Victory history** — individual synthetic Bounty event names, dates, and placements.

![Synthetic Bounty history, 390 px](screenshots/bounty-history-390.png)

**Large medal previews** — volumetric Classic, Bounty, and Phoenix awards; source artwork is shown separately as identity reference.

![Medal concept board, 390 px](screenshots/medal-concepts-390.png)

**Earned and locked states** — the same concepts at interface scale with an earned treatment and a dimmed, locked state.

![Earned and locked medal states, 390 px](screenshots/concept-states-390.png)

**Championship concept** — a standalone trophy with its own hierarchy above the format medals.

![Championship trophy concept, 390 px](screenshots/championship-concept-390.png)

The viewport, document width, page height, captured scroll offset, image load status, and browser version are recorded in [`screenshots/browser-qa.json`](screenshots/browser-qa.json). All seven captures measured a 390 px document width; no horizontal overflow was observed.

## Recreate the mobile captures

From the repository root, with a recent Node.js and Google Chrome installed, run `node docs/trophy-collection-design/capture-screenshots.mjs`. It starts a disposable loopback file server and headless Chrome with 390 × 844 device emulation, writes viewport screenshots and browser measurements to `screenshots/`, then shuts down. Set `CHROME_BIN` if Chrome is installed at a different path. Tournament art thumbnails in the concept board are loaded from their public RERAISE URLs; all player and event data remains synthetic. The transparent PNG renders are generated concept artwork, not production-ready awarding assets.

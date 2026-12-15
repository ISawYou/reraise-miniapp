# Player Experience V2 local preview

## Launch

From the repository root:

```sh
node tools/player-experience-v2-preview/serve.mjs
```

Open `http://127.0.0.1:4179`. The server binds to loopback, serves the static prototype and existing files from `public/`, and needs no application database. All player and event values are synthetic. Controls switch design direction, account state, screen and up to three mock showcase selections.

For Finder, double-click `tools/player-experience-v2-preview/Player Experience V2 Preview.command`. It starts the loopback preview if needed and opens the default browser. The server log and PID are kept under `/tmp`; close the preview with `kill "$(cat /tmp/reraise-player-experience-v2-preview.pid)"` in Terminal.

To regenerate screenshots, install the browser runner temporarily and run:

```sh
npm install --no-save --package-lock=false @playwright/test
npx playwright install chromium
PREVIEW_SCREENSHOT_DIR=docs/player-experience-v2-preview/screenshots \
  node tools/player-experience-v2-preview/capture.mjs
```

Capture checks actual document width and local image loads at 360, 390, 430 and 1440 pixels. The prototype is outside `app/` and `public/`; there is no production preview route.

## AS-IS application screenshots

Captured from the production build of baseline main `3136078…` on local PostgreSQL with synthetic signed sessions. All routes measured `document.documentElement.scrollWidth === window.innerWidth` at 360/390/430/1440.

| Route | 360 | 390 | 430 | Desktop |
| --- | --- | --- | --- | --- |
| Home | [360](screenshots/as-is/home-360.png) | [390](screenshots/as-is/home-390.png) | [430](screenshots/as-is/home-430.png) | [1440](screenshots/as-is/home-1440.png) |
| Tournament list | [360](screenshots/as-is/tournament-list-360.png) | [390](screenshots/as-is/tournament-list-390.png) | [430](screenshots/as-is/tournament-list-430.png) | [1440](screenshots/as-is/tournament-list-1440.png) |
| Own profile | [360](screenshots/as-is/own-profile-360.png) | [390](screenshots/as-is/own-profile-390.png) | [430](screenshots/as-is/own-profile-430.png) | [1440](screenshots/as-is/own-profile-1440.png) |
| Visitor profile | [360](screenshots/as-is/visitor-profile-360.png) | [390](screenshots/as-is/visitor-profile-390.png) | [430](screenshots/as-is/visitor-profile-430.png) | [1440](screenshots/as-is/visitor-profile-1440.png) |
| Achievements | [360](screenshots/as-is/achievements-360.png) | [390](screenshots/as-is/achievements-390.png) | [430](screenshots/as-is/achievements-430.png) | [1440](screenshots/as-is/achievements-1440.png) |
| Trophy collection | [360](screenshots/as-is/collection-360.png) | [390](screenshots/as-is/collection-390.png) | [430](screenshots/as-is/collection-430.png) | [1440](screenshots/as-is/collection-1440.png) |
| Classic medal detail | [360](screenshots/as-is/classic-detail-360.png) | [390](screenshots/as-is/classic-detail-390.png) | [430](screenshots/as-is/classic-detail-430.png) | [1440](screenshots/as-is/classic-detail-1440.png) |
| Player results | [360](screenshots/as-is/results-360.png) | [390](screenshots/as-is/results-390.png) | [430](screenshots/as-is/results-430.png) | [1440](screenshots/as-is/results-1440.png) |

## Candidate authenticated application screenshots

Captured from the production build of this candidate with synthetic signed sessions and disposable database fixtures. The focused browser run also checks measured document width at 360/390/430/1440px. Full-width/mobile route captures are attached by the verification workflow; selected review images are committed here.

| Route | Mobile 390 | Desktop 1440 |
| --- | --- | --- |
| Home | ![Candidate Home, 390px](screenshots/after/home-390.png) | — |
| Tournament list | ![Tournament list, 390px](screenshots/after/tournament-list-390.png) | — |
| Own profile | ![Own profile, 390px](screenshots/after/own-profile-390.png) | ![Own profile, desktop](screenshots/after/own-profile-1440.png) |
| Visitor profile | ![Visitor profile, 390px](screenshots/after/visitor-profile-390.png) | — |
| Achievements | ![Achievements, 390px](screenshots/after/achievements-390.png) | — |
| Trophy collection | ![Trophy collection, 390px](screenshots/after/trophy-collection-390.png) | ![Trophy collection, desktop](screenshots/after/trophy-collection-1440.png) |
| Main Event detail | ![Main Event history, 390px](screenshots/after/main-event-detail-390.png) | ![Main Event history, desktop](screenshots/after/main-event-detail-1440.png) |

## Concept screen index

Each concept includes Home, own profile, visitor profile, trophy collection, medal detail and showcase editor. Home and own profile are captured at all requested widths; the remaining screens are captured at 390px and desktop. Empty and one-medal own-profile states are also included at 390px.

| Direction | Home 390 | Own profile 390 | Visitor profile 390 | Collection 390 | Detail 390 | Editor 390 |
| --- | --- | --- | --- | --- | --- | --- |
| Premium Player Card | ![Home, concept A](screenshots/card-home-390.png) | ![Profile, concept A](screenshots/card-own-390.png) | [Visitor](screenshots/card-public-390.png) | [Collection](screenshots/card-collection-390.png) | [Detail](screenshots/card-detail-390.png) | [Editor](screenshots/card-editor-390.png) |
| Player Showcase | ![Home, concept B](screenshots/showcase-home-390.png) | ![Profile, concept B](screenshots/showcase-own-390.png) | [Visitor](screenshots/showcase-public-390.png) | [Collection](screenshots/showcase-collection-390.png) | [Detail](screenshots/showcase-detail-390.png) | [Editor](screenshots/showcase-editor-390.png) |
| Combined | Home uses the compact Player Card | Expressive profile showcase | [Visitor](screenshots/combined-public-390.png) | [Collection](screenshots/combined-collection-390.png) | [Detail](screenshots/combined-detail-390.png) | [Editor](screenshots/combined-editor-390.png) |

State examples: [empty profile A](screenshots/card-own-empty-390.png), [one-medal profile A](screenshots/card-own-newbie-390.png), [empty profile B](screenshots/showcase-own-empty-390.png), [one-medal profile B](screenshots/showcase-own-newbie-390.png), [empty profile C](screenshots/combined-own-empty-390.png), [one-medal profile C](screenshots/combined-own-newbie-390.png). In C, Home keeps the compact identity card; the profile gets the expressive showcase, shared emerald/gold details and a blank explanatory progression slot with no level/XP value. The capture directory also contains 360/430/desktop Home and profile screens and desktop versions of all six screens for all three concepts.

## Candidate screenshots

After the trophy implementation, the authenticated CI browser workflow captures Home, tournament list, own/visitor profile, achievements, collection and Main Event detail at 360/390/430/1440px with synthetic signed authentication. Its artifact is named `trophy-collection-authenticated-screenshots` and includes measured overflow, route screenshots and the two concept sets.

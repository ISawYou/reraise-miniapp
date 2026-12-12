# RERAISE Winter Edition · visual concepts

## Final visual proposal · Emerald Clubhouse with crystalline snow

The requested direction combines the dark emerald RERAISE club palette and warm gold lighting with more visible, six-armed crystalline flakes. The latest review set below is captured from the actual local application routes using a signed synthetic session and disposable PostgreSQL seed. It includes the real Home, player profile, and tournament list pages, their shared navigation and actual tournament artwork. No production accounts or data were used. The portrait is a generated synthetic fixture.

### Authenticated actual routes · 390 px mobile

| Route | Winter ON | Winter OFF |
| --- | --- | --- |
| Home | ![Authenticated Home, winter on](winter-premium-routes/actual-home-on-390.png) | ![Authenticated Home, winter off](winter-premium-routes/actual-home-off-390.png) |
| Player profile | ![Authenticated profile, winter on](winter-premium-routes/actual-profile-on-390.png) | ![Authenticated profile, winter off](winter-premium-routes/actual-profile-off-390.png) |
| Tournament list | ![Authenticated tournament list, winter on](winter-premium-routes/actual-tournaments-on-390.png) | ![Authenticated tournament list, winter off](winter-premium-routes/actual-tournaments-off-390.png) |

### Authenticated actual routes · 1440 px desktop

| Route | Winter ON | Winter OFF |
| --- | --- | --- |
| Home | ![Authenticated desktop Home, winter on](winter-premium-routes/actual-home-on-1440.png) | ![Authenticated desktop Home, winter off](winter-premium-routes/actual-home-off-1440.png) |
| Player profile | ![Authenticated desktop profile, winter on](winter-premium-routes/actual-profile-on-1440.png) | ![Authenticated desktop profile, winter off](winter-premium-routes/actual-profile-off-1440.png) |
| Tournament list | ![Authenticated desktop tournament list, winter on](winter-premium-routes/actual-tournaments-on-1440.png) | ![Authenticated desktop tournament list, winter off](winter-premium-routes/actual-tournaments-off-1440.png) |

[View a 4.5-second Home animation recording](winter-premium-routes/actual-home-animation-390.webm).

The local route run authenticated through the application's signed `reraise_session` cookie and queried a disposable PostgreSQL instance populated with synthetic player, tournament, registration and result rows. The winter ON/OFF state came from the existing runtime settings path; no preview route or production configuration was added. `browser-qa.json` records per-route viewport and document widths, avatar and hat bounds, loaded image assets, seasonal element counts, navigation bounds and SVG ID uniqueness. Across the 12 captures, `scrollWidth` equals the viewport width, all images load, and repeated hat SVG IDs are unique. On mobile Home/Profile the avatar is 48/72 px and the hat overlaps 27% of the avatar box; the garland sits above Home content and is omitted from the tournament list so it cannot cover its Back control. Winter OFF has no hat, snow or garland. Snow remains decorative and pointer-transparent.

The four corners of Home receive restrained evergreen sprigs and small gold ornaments. The eight larger warm bulbs hang on a curved wire, with soft pulsing glow. The active tournament card gets a clearer double frost/gold edge treatment while its existing format artwork remains untouched. The greeting banner stays removed.

The profile hero now lets the complete avatar hat extend past the card's top edge; the hero's decorative glow remains clipped to the rounded card. The authenticated 390px profile capture shows the full pompom, crown, and fur brim while leaving the player's face clear. Winter OFF still renders without the hat or other seasonal decorations.

The separate [tournament trophy visual inventory](WINTER_TROPHY_VISUAL_INVENTORY.md) records the current format art, achievement visuals, profile entry points, and open product checks. It is an inventory/proposal only.

## Earlier concept comparison

Two visual directions were prepared for owner review. Both use the same synthetic screen content and actual shared RERAISE components, including tournament artwork/cards, profile avatar and profile metrics. The concept screenshots below were captured locally in Chromium at 390 × 844 and 1440 × 1000; their fixture contains no production player data.

## Direction A · Emerald Clubhouse

Near-black emerald surfaces, warm gold light, softly frosted card edges, understated snow and velvet red avatar hats. This keeps the current premium club palette and adds warm seasonal light only to the Home/list lead card and profile hero.

### Mobile · 390 px

| Home · winter ON | Home · winter OFF |
| --- | --- |
| ![Emerald Clubhouse Home, winter on](winter-premium-previews/winter-clubhouse-home-on-390.png) | ![Emerald Clubhouse Home, winter off](winter-premium-previews/winter-clubhouse-home-off-390.png) |

![Emerald Clubhouse player profile at 390px](winter-premium-previews/winter-clubhouse-profile-on-390.png)

![Emerald Clubhouse tournament list at 390px](winter-premium-previews/winter-clubhouse-tournaments-on-390.png)

### Desktop · 1440 px

[Home · winter ON](winter-premium-previews/winter-clubhouse-home-on-desktop.png) · [Home · winter OFF](winter-premium-previews/winter-clubhouse-home-off-desktop.png) · [Player profile](winter-premium-previews/winter-clubhouse-profile-on-desktop.png) · [Tournament list](winter-premium-previews/winter-clubhouse-tournaments-on-desktop.png)

## Direction B · Frosted Glass

A genuinely cooler treatment: mineral teal light, silvery frosted card edges, icy glass bulbs and brighter crystalline flakes. It preserves the same RERAISE gold action color and red velvet hat while shifting the atmosphere to a winter-night palette.

### Mobile · 390 px

| Home · winter ON | Home · winter OFF |
| --- | --- |
| ![Frosted Glass Home, winter on](winter-premium-previews/winter-frost-home-on-390.png) | ![Frosted Glass Home, winter off](winter-premium-previews/winter-frost-home-off-390.png) |

![Frosted Glass player profile at 390px](winter-premium-previews/winter-frost-profile-on-390.png)

![Frosted Glass tournament list at 390px](winter-premium-previews/winter-frost-tournaments-on-390.png)

### Desktop · 1440 px

[Home · winter ON](winter-premium-previews/winter-frost-home-on-desktop.png) · [Home · winter OFF](winter-premium-previews/winter-frost-home-off-desktop.png) · [Player profile](winter-premium-previews/winter-frost-profile-on-desktop.png) · [Tournament list](winter-premium-previews/winter-frost-tournaments-on-desktop.png)

## Preview and QA

Open the image files under [`docs/winter-premium-routes/`](winter-premium-routes/) for the latest authenticated full-page route captures and QA measurements. Open [`docs/winter-premium-previews/`](winter-premium-previews/) for the earlier A/B concepts. The concept screenshots are full-page browser captures, not component crops. To run the local app preview, use the repository's normal development setup with a disposable database, sign in with a synthetic local session, and set the existing seasonal appearance settings through the local admin settings API; no special route is needed.

The production seasonal setting schema and emergency OFF override are unchanged. The greeting text banner is removed. `holidayBanner` remains the same persisted setting and now controls only the compact decorative Home divider.

For a local A/B visual check while the seasonal mode is ON, open DevTools Console and run `document.documentElement.dataset.winterConcept = "frost"` to preview Direction B; run `delete document.documentElement.dataset.winterConcept` to return to Direction A. The draft's default presentation is Direction A. The screenshots are fixtures and no preview route has been added to the application.

# RERAISE Winter Edition · visual concepts

Two visual directions are prepared for owner review before selecting a final treatment. Both use the same synthetic screen content and actual shared RERAISE components, including tournament artwork/cards, profile avatar and profile metrics. Browser screenshots were captured locally in Chromium at 390 × 844 and 1440 × 1000. The fixture contains no production player data.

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

Open the image files under [`docs/winter-premium-previews/`](winter-premium-previews/) to inspect the two directions and the OFF comparison. These PNGs are full-page browser captures, not component crops. The screenshot run measured `document.documentElement.scrollWidth` and the rendered main width at both viewports: all 16 captures fit their viewport. It also checked that every loaded `<img>` had a non-zero natural width and that Winter OFF rendered no hat, snowflakes or garland bulbs.

The production seasonal setting schema and emergency OFF override are unchanged. The greeting text banner is removed. `holidayBanner` remains the same persisted setting and now controls only the compact decorative Home divider.

For a local A/B visual check while the seasonal mode is ON, open DevTools Console and run `document.documentElement.dataset.winterConcept = "frost"` to preview Direction B; run `delete document.documentElement.dataset.winterConcept` to return to Direction A. The draft's default presentation is Direction A. The screenshots are fixtures and no preview route has been added to the application.

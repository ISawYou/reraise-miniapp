# Tournament artwork source inventory

Checked read-only on 13 December 2026. The effective source list comes from the public application endpoint [`/api/tournament-visuals`](https://re-raise.ru/api/tournament-visuals), then each configured original was probed with a ranged GET. The table records the configured source and observed response; it does not fetch or expose player data.

| Tournament type | Effective original artwork source | Result | Card derivative |
| --- | --- | --- | --- |
| Classic | [Stored Classic artwork](https://re-raise.ru/storage/tournament-assets/classic-1787704524584-a03f01a9-6e21-47cb-8fc4-9edba34bf21c.png) | Available · PNG | Not configured |
| Qualification Final | [`/tournament-assets/classic.png`](https://re-raise.ru/tournament-assets/classic.png) | **Missing · HTTP 404** | Not configured |
| Phoenix | [Stored Phoenix artwork](https://re-raise.ru/storage/tournament-assets/phoenix-1787704741851-cf3e77da-3440-4e9e-9746-564da1390968.png) | Available · PNG | Not configured |
| Deep Stack | [Stored Deep Stack artwork](https://re-raise.ru/storage/tournament-assets/deep_stack-1787704730002-97620653-d8ad-4327-b836-f6a4173e6cd3.png) | Available · PNG | Not configured |
| Bounty | [Stored Bounty artwork](https://re-raise.ru/storage/tournament-assets/bounty-1787704710640-0c8c6d6d-cc50-4eeb-8da1-ca163cb77590.png) | Available · PNG | Not configured |
| Boss Bounty | [Stored Boss Bounty artwork](https://re-raise.ru/storage/tournament-assets/boss_bounty-1787704719987-9a98b30e-3909-4f4e-89ab-f358fd03c142.png) | Available · PNG | Not configured |
| Win The Button | [Stored Win The Button artwork](https://re-raise.ru/storage/tournament-assets/win_the_button-1787704724973-6859aebc-99dc-4a16-a0da-b59411142219.png) | Available · PNG | Not configured |
| Mystery Bounty | [Stored Mystery Bounty artwork](https://re-raise.ru/storage/tournament-assets/mystery_bounty-1787704736678-ee4e4296-8e1e-4e8b-8132-32ec90c8a4cc.png) | Available · PNG | Not configured |
| Crazy Pineapple | [`public/tournament-assets/pineapple.png`](https://re-raise.ru/tournament-assets/pineapple.png) | Available · repo asset | [`pineapple-card.png`](https://re-raise.ru/tournament-assets/pineapple-card.png) |
| Bomb Pot | [`public/tournament-assets/bomb-pot.png`](https://re-raise.ru/tournament-assets/bomb-pot.png) | Available · repo asset | [`bomb-pot-card.png`](https://re-raise.ru/tournament-assets/bomb-pot-card.png) |
| Boost Rating | [`public/tournament-assets/boost-rating.png`](https://re-raise.ru/tournament-assets/boost-rating.png) | Available · repo asset | [`boost-rating-card.png`](https://re-raise.ru/tournament-assets/boost-rating-card.png) |
| Free-roll | [`public/tournament-assets/free-roll.png`](https://re-raise.ru/tournament-assets/free-roll.png) | Available · repo asset | [`free-roll-card.png`](https://re-raise.ru/tournament-assets/free-roll-card.png) |
| Omaha / Hold’em Mix | [`public/tournament-assets/omaha-holdem-mix.png`](https://re-raise.ru/tournament-assets/omaha-holdem-mix.png) | Available · repo asset | [`omaha-holdem-mix-card.png`](https://re-raise.ru/tournament-assets/omaha-holdem-mix-card.png) |
| Progressive Knockout | [`public/tournament-assets/progressive-knockout.png`](https://re-raise.ru/tournament-assets/progressive-knockout.png) | Available · repo asset | [`progressive-knockout-card.png`](https://re-raise.ru/tournament-assets/progressive-knockout-card.png) |

**Resolved result:** 13 configured sources return image data; Qualification Final currently points to the absent Classic path and returns 404. The current Classic uploaded artwork is a separate valid URL, but it is not the configured Qualification Final source. Do not silently substitute it without product approval. The source endpoint also shows no card derivatives for the seven admin-uploaded originals; they still have valid original PNGs.

## Medal references

The current art direction consists of three generated transparent PNG concepts: `assets/premium-classic.png`, `assets/premium-bounty.png`, and `assets/premium-phoenix.png`. The tournament art above is used only as an identity reference; it is not copied, cropped, or used as finished medal artwork. The concepts use different silhouettes and materials while retaining a shared premium collectible finish. Classic is an emerald-and-gold embossed spade; Bounty is a dark-metal hunter's crest with a restrained ruby detail; Phoenix is a sculpted gold bird with garnet enamel.

The separate generated championship concept is `assets/premium-championship.png`, a large gold cup with emerald and laurel details. It is intentionally more prestigious and visually separate from ordinary format medals and the existing achievement system. In the prototype, the synthetic Final Month title is shown separately and included in the synthetic Classic count rather than double-counted. Concept previews include earned and locked states without implementing award rules.

## Recheck command

The runtime configuration is mutable through the existing admin visual settings, so recheck sources before any implementation or release. Read the endpoint, then verify every `assetUrl` with an HTTP GET. Never use an asset filename or a local default path as proof that a production asset is available.

# Tournament trophy asset manifest

This is a design-only asset set. It contains 14 tournament-format medals and one separate championship trophy. All PNGs have RGBA transparency. Full-resolution generated originals are preserved under `assets/trophies/original/`; responsive mobile derivatives are capped at 384 pixels on the longest edge under `assets/trophies/mobile/`.

| Format | Distinctive medal identity | Full-resolution original | Mobile derivative | Artwork reference status |
| --- | --- | --- | --- | --- |
| Classic | Emerald enamel and raised gold spade | [1254×1254 · 3042 KB](assets/trophies/original/classic.png) | [384×384 · 294 KB](assets/trophies/mobile/classic.png) | Stored Classic artwork available; identity reference only |
| Qualification Final | Gold architectural gateway, finalist steps, emerald summit | [1147×1371 · 2250 KB](assets/trophies/original/qualification-final.png) | [321×384 · 192 KB](assets/trophies/mobile/qualification-final.png) | Configured path returns 404; concept uses format semantics |
| Phoenix | Sculpted rising bird, spread gold wings, garnet enamel | [1254×1254 · 1520 KB](assets/trophies/original/phoenix.png) | [384×384 · 167 KB](assets/trophies/mobile/phoenix.png) | Stored Phoenix artwork available; identity reference only |
| Deep Stack | Tower of emerald and gold chip tiers with hourglass relief | [1024×1536 · 2638 KB](assets/trophies/original/deep-stack.png) | [256×384 · 148 KB](assets/trophies/mobile/deep-stack.png) | Stored Deep Stack artwork available; identity reference only |
| Bounty | Dark forged hunter crest, brimmed hat, ruby detail | [1086×1448 · 1787 KB](assets/trophies/original/bounty.png) | [288×384 · 134 KB](assets/trophies/mobile/bounty.png) | Stored Bounty artwork available; identity reference only |
| Boss Bounty | Six-point frontier sheriff star and boss insignia | [1254×1254 · 1981 KB](assets/trophies/original/boss-bounty.png) | [384×384 · 199 KB](assets/trophies/mobile/boss-bounty.png) | Stored Boss Bounty artwork available; identity reference only |
| Win The Button | Thick dealer-button puck with milled radial edge | [1254×1254 · 2612 KB](assets/trophies/original/win-the-button.png) | [384×384 · 258 KB](assets/trophies/mobile/win-the-button.png) | Stored Win The Button artwork available; identity reference only |
| Mystery Bounty | Sealed emerald envelope with dimensional keyhole | [1448×1086 · 1667 KB](assets/trophies/original/mystery-bounty.png) | [384×288 · 132 KB](assets/trophies/mobile/mystery-bounty.png) | Stored Mystery Bounty artwork available; identity reference only |
| Crazy Pineapple | Sculpted pineapple fruit and leafy crown | [1086×1448 · 1835 KB](assets/trophies/original/crazy-pineapple.png) | [288×384 · 156 KB](assets/trophies/mobile/crazy-pineapple.png) | Repository tournament artwork available; identity reference only |
| Bomb Pot | Forged pot vessel and short amber-tipped fuse | [1254×1254 · 2000 KB](assets/trophies/original/bomb-pot.png) | [384×384 · 208 KB](assets/trophies/mobile/bomb-pot.png) | Repository tournament artwork available; identity reference only |
| Boost Rating | Rising gold arrow integrated with tiered chip steps | [1312×1199 · 2318 KB](assets/trophies/original/boost-rating.png) | [384×351 · 229 KB](assets/trophies/mobile/boost-rating.png) | Repository tournament artwork available; identity reference only |
| Free-roll | Emerald poker chip framed by gold wings | [1536×1024 · 2843 KB](assets/trophies/original/free-roll.png) | [384×256 · 171 KB](assets/trophies/mobile/free-roll.png) | Repository tournament artwork available; identity reference only |
| Omaha / Hold’em Mix | Interwoven poker planes with four suit reliefs | [1536×1024 · 2519 KB](assets/trophies/original/omaha-holdem-mix.png) | [384×256 · 135 KB](assets/trophies/mobile/omaha-holdem-mix.png) | Repository tournament artwork available; identity reference only |
| Progressive Knockout | Broken tiered rings and advancing bounty shard | [1312×1199 · 2185 KB](assets/trophies/original/progressive-knockout.png) | [384×351 · 216 KB](assets/trophies/mobile/progressive-knockout.png) | Repository tournament artwork available; identity reference only |
| Championship (special) | Standalone gold cup, emerald jewel and laurel base | [1070×1470 · 1737 KB](assets/trophies/original/championship.png) | [279×384 · 133 KB](assets/trophies/mobile/championship.png) | Special trophy; Classic artwork used only as palette reference |

The originals total approximately 32 MB; the complete mobile set totals approximately 2.7 MB. The existing accepted preview images at `assets/premium-classic.png`, `premium-bounty.png`, `premium-phoenix.png`, and `premium-championship.png` remain unchanged. The new canonical originals were generated at higher resolution from the same accepted concepts.

## State rendering

Every format has an earned and a locked UI presentation. The screenshot fixture marks a format earned when its synthetic count is nonzero and locked at zero; these are mock states, not award rules. Locked art remains legible with moderate desaturation and brightness reduction plus a lock marker. The championship trophy is displayed in a separate special-trophy panel.

Achievement artwork and original tournament card artwork are untouched. All source mappings and the Qualification Final 404 finding are documented in [`ARTWORK_INVENTORY.md`](ARTWORK_INVENTORY.md).

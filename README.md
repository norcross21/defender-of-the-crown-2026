# Defender of the Crown · 2026 High-Resolution Rebuild

A faithful 2026 high-resolution web remaster of Cinemaware's 1986 Amiga classic **Defender of the Crown**, rebuilt directly from deep binary archaeology of the original 1986 Amiga ADF floppy disk images (`Defender1` & `Defender2`).

## Authentic 1986 Amiga Foundations Preserved
- **Exact 18 Shires of Medieval England & Wales** (`Cumbria` through `Sussex`) with exact pixel-accurate clickable territory masks decoded from `map.scene`, exact monthly shire tax incomes, vassal counts, Sherwood Forest canopy, and adjacency graph extracted directly from the Amiga 68000 `HUNK_DATA` segment.
- **Exact 4 Playable Saxon Heroes & Rival Norman Barons** (`Wilfred of Ivanhoe`, `Cedric of Rotherwood`, `Geoffrey Longsword`, `Wolfric the Wild`, `Robin of Locksley`, `Brian de Bois-Guilbert`, `Philip Malvoisin`, `Reginald Front-de-Boeuf`) with exact Amiga Leadership, Jousting, and Swordplay stats.
- **Original 1986 Amiga PCM Audio Samples**: Genuine 8-bit signed Paula PCM audio (`KaKlop.Data` horse hooves and `Clang.Dat` steel sword clash) decoded directly from the ADF disks played over a Web Audio soundtrack. Nine tunes (title and character choice, tournament, raids, sieges, battles, Sherwood, romance, victory and defeat) are the original 1986 score, read note for note from the disks and rendered in high fidelity (`tools/render_original_music.py`). The disks hold no tune for the map, so that one is a new composition.
- **2026 HD vs 1986 Amiga Toggle**: Switch seamlessly between museum-grade 2026 painterly oil artwork and authentic decoded 32-color 5-bitplane 1986 Amiga `.scene` plates.

## Playable Modes
- **Grand Strategy Map**: Collect shire taxes, recruit Soldiers (1g), Knights (8g), Catapults (15g), and build Stone Castles (20g), march Campaign Armies, seek aid from Robin of Locksley in Sherwood Forest, and liberate captive Saxon ladies.
- **First-Person Ashby-de-la-Zouche Jousting**: Gallop down your side of the barrier while your rival thunders up his, with lance sway, shield boss sweet-spot aiming, slow-motion unhorsing, and authentic horse-strike banishment rules.
- **Midnight Castle Raids & Real-Time Swordfighting**: Infiltrate Norman keeps by moonlight, cut high or low where his guard is open, parry the raised blade, and answer while he reels, plunder treasuries, or rescue captive Saxon ladies.
- **Interactive Catapult / Trebuchet Sieges**: Bombard Norman fortresses with Boulders (progressive wall breaches), Greek Fire (flaming ramparts), and Disease (plague haze) across dynamic winds.
- **Live Tactical Field Battles**: Whole armies in ranks, with banners, archers and knights on the wings. Every man on the field is one from your army roll. Switch live between Ferocious Attack, Stand & Fight, Outflank, and Wild Retreat.

## Local Development & Verification
```bash
node tests/verify.mjs
node tests/rules.mjs
node tests/music.mjs
python3 -m http.server 8197
```

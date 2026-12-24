# Credits

Work by other people that is used in Moto Hunter. The game's own code is covered by [LICENSE](LICENSE). Everything listed here keeps its own license.

## Libraries

| What | By | License | Source |
| --- | --- | --- | --- |
| three.js r128 | three.js authors | MIT | https://github.com/mrdoob/three.js |

## Art and audio

| File in this repo | Original title | By | License | Source | Changes made |
| --- | --- | --- | --- | --- | --- |
| `textures/planks.jpg`, `textures/planks_normal.jpg` | Weathered Brown Planks | Dimitrios Savva (photography), Rico Cilliers (processing), Poly Haven | CC0 | https://polyhaven.com/a/weathered_brown_planks | 1K version; shifted so the tile's edge falls between two boards, shading (AO) baked into the color, saved again as JPG |

## Radio voices

The lines in `sound/voice/` are computer speech, made for this game with `tools/voice/render.py`. No actor was recorded for them, and the model itself is not part of this repo.

| What | By | License | Source | Changes made |
| --- | --- | --- | --- | --- |
| Kokoro-82M v1.0, the text-to-speech model that spoke the lines (voices af_heart, am_michael, am_puck, bf_emma, bm_lewis, am_fenrir, am_eric, am_echo, am_onyx, bm_george) | hexgrad | Apache 2.0 | https://github.com/hexgrad/kokoro | Pitch and pace set per character, then a CB radio sound added |
| kokoro-onnx, which runs the model | thewh1teagle | MIT | https://github.com/thewh1teagle/kokoro-onnx | None |

## Adding art or audio

- Only use work under **CC0** or **CC BY**. Check the license on the item's own page, because OpenGameArt and Freesound also host licenses that don't fit here, such as CC BY-NC, CC BY-SA and GPL.
- Add a row above in the same commit as the file. For CC BY, name the author as they ask to be named, give the license version with a link (for example [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)), link to the item's page, and say what was changed ("trimmed and turned into a loop", or "none"). List CC0 work too, so its origin is on record.

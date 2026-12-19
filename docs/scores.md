# Scores

Percentage of words wrong. Lower is better. The range shows how far the score could move by chance.

Run `npm run score -- <folder> --part test`. Choose settings with `--part tune` only.

| Date | Clips | Version | Original | With context |
|---|---|---|---|---|
| 2026-12-18 | LRS3 spoken, tune, 261 | Auto-AVSR int8, greedy | 33.3 (29.7 to 37.1) | 32.8 (29.0 to 36.6) |
| 2026-12-18 | LRS3 spoken, test, 400 | Auto-AVSR int8, greedy | 30.6 (27.6 to 33.7) | 29.7 (26.8 to 32.8) |

The sentence reader replaced greedy decoding for finished phrases. Its search width and weights were chosen on the tune clips.

| Date | Clips | Version | Whole sentence | With context |
|---|---|---|---|---|
| 2026-12-18 | LRS3 spoken, test, 400 | Decoder + CTC + language model, int8, beam 10 | 25.8 (22.7 to 29.1) | 25.7 (22.6 to 29.0) |

These clips show people talking aloud and are already cropped. They do not test silent mouthing or the app's own camera cropping. Practice recordings do.

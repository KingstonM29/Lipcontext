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

## Personal comparison

Keep at least five different prompts in order in **Practice** on the Mac. For a more useful comparison, work through all 100 in similar lighting and mouth them silently. Run `npm run score -- --personal` in the repo. Both groups must contain clips. A smaller word error rate on the same held-out phrases means fewer errors. Look at the number of changed, improved and worsened clips as well.

This local experiment aligns the known words of the `tune` prompts to the decoder output by edit distance. It simulates correcting or confirming each aligned word, so a bad alignment may produce an incorrect label. It scores only the `test` prompts and never learns from them. The command neither reads nor modifies the live profile. Practice clips have no calibrated motion traces, so this comparison uses only the visual encoder. It excludes saved phrase matching. It prints example transcripts in the local terminal.

A smoke test with 35 spoken LRS3 tuning clips and 35 other test clips gave 28.2% word error with and without examples. There were no automatic changes. A separate replay check reused each of 40 tuning clips at slightly different brightness levels, simulating two labeled examples and a third reading. The word error count fell from 99 to 82 before the context pass. Replays check that matching works. They cannot establish improvement on fresh silent speech.

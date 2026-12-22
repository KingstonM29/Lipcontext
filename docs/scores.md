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

## Two pretrained readers

The optional Mac mode compares full sentence candidates from Auto-AVSR and [FLARE Large](https://huggingface.co/Anony94/FLARE-checkpoints). The [FLARE paper](https://arxiv.org/html/2610.19559v1#S4.T2) describes both face-plus-lip and lip-only evaluation. Lipcontext uses the Transformer decoder with the lip stream alone. It does not run the larger FLARE-LLM system.

### Matched evaluation

The same 400 held-out LRS3 clips contain 2,945 reference words. Each reader saw the same pre-cropped video at 25 fps. The language model checked each clip independently. No sound, personal corrections, saved phrases or test references influenced predictions.

| Reader | Word edits | Word error rate |
|---|---:|---:|
| Auto-AVSR with context, rerun | 751 | 25.5% |
| FLARE Large alone | 703 | 23.9% |
| Combined, before context | 619 | 21.0% |
| Combined with context | 616 | 20.9% |

The combined captions had 135 fewer edits, an 18% relative reduction. Of 400 clips, 98 had fewer errors, 42 had more, and 260 had the same error count. Exact normalized sentences increased from 172 to 182. Resampling the same clip pairs 10,000 times gave a 95% bootstrap interval of 2.6 to 6.7 percentage points for the reduction. This measures variation within this spoken-video sample. Fresh silent speech is [much harder](#silent-mouthing), and webcam crops remain unmeasured.

We ran Auto-AVSR in Node with three ONNX intra-op threads and FLARE in PyTorch on CPU with four threads. We saved hypotheses in the test workspace to score the same outputs with and without combining. The paired baseline differs slightly from the earlier 25.7% run. Runtime and thread settings can affect quantized decoding. The FLARE beam width was eight. On the separate 261 tuning clips we tried different score scales and model weights. We chose a 45% weight for Auto-AVSR and 55% for FLARE. The app picks the complete candidate with the lowest expected number of word edits across the two distributions, then applies context. On a missing second result it keeps Auto-AVSR.

### Check your own silent speech

After installing the optional reader, keep several **Practice** prompts in order. Run `npm run score -- --flare --part test` to compare the same held-out clips across models. Every fifth prompt is a test phrase. For a public benchmark directory use `npm run score -- <folder> --flare --part test`. The command prints examples locally and reports how many captions improved or worsened. It leaves personal learning and the phrase list out of the comparison. Small samples can move substantially with a single word.

## Sentences offered after a wrong caption

A head shake offers three other sentences. These counts cover only the held-out LRS3 clips whose caption was wrong, before the last context pass.

| Reader | Wrong captions | One of the three is exactly right | Word edits if the best is picked |
|---|---:|---:|---:|
| Auto-AVSR | 228 of 400 | 39 (17%) | 751 → 599 |
| Auto-AVSR and FLARE | 221 of 400 | 67 (30%) | 619 → 401 |

A fourth sentence would add 2 and 9 right ones. Even with every sentence the readers considered, the right one is there 20% and 42% of the time. These people spoke aloud, so expect less when mouthing silently. The way to choose was picked on the separate tuning clips.

## Silent mouthing

Auto-AVSR alone, without context, got 78.5% of words wrong on 98 silently mouthed clips from [SoniSpeech](https://arxiv.org/html/2608.00803). One sentence in a hundred was exact. All clips show the same person in two sessions, so this is a rough figure. It is about three times the error rate on people speaking aloud.

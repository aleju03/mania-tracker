# Companella: charts and analysis

## Chart identity and rates

Exact bytes are the identity: SHA-256 over the original byte sequence, computed
before anything decodes text. MD5 is the compatibility reference from the
`.osr`. A copied `.osu` can carry a stale `BeatmapID`; it is shown as the
uploader's own metadata and never promotes anything into the official catalogue.

`chart-matching.ts` is read-only. It finds candidates from
`beatmap_chart_families` (topology first, then edge keys), reads their cached
bytes, and compares. It **never writes to that table**: an upload that appears
to bridge two official families reports `ambiguous` for a human, because merging
them would change the ratings of players who never touched this integration.

Directional convention, tested in both argument orders:

```
uploaded_time = reference_time × timeScale + timeOffsetMs
relativeRate  = 1 / timeScale
```

So a 1.2× edit of the reference has `timeScale ≈ 0.8333` and `relativeRate ≈
1.2`. A nonzero offset moves the chart in time and does not change the rate.

Three relationships are kept apart, because conflating them is how a rate edit
inherits someone else's calibration:

- `exact_file`: identical bytes.
- `strict_note_rate_copy`: every note and hold endpoint corresponds under one
  uniform transform.
- `padded_family`: the same chart with a few notes slipped in. Duplicate
  *evidence*, nothing more.

Gameplay settings (OD, BPM, SV, breaks) are reported as differences, never
folded into the relationship: identical notes can judge completely differently.
Scroll speed is compared as a whole timeline under the time transform (the
parser's multipliers are already relative to each file's main BPM, so a rate
copy keeps them and only moves their times); removing or flattening SVs does
not survive that. A fresh match also returns the original's OD. The rating
judges the replay at the higher of that and the file's own OD, so a copy with
easier windows keeps no more holds than the original would have and a copy with
harder windows is judged as it was played. That OD is not stored. A placed copy
with a higher OD is also held to its own OD on the dan OD floor, and one with a
lower OD credits no dan.

The lookup first compares every chart with the upload's exact note sequence
(`topology_key`); a strict match there settles it at once, since the upload is
that chart. Otherwise it walks the charts sharing either end (head/tail keys) in
one beatmap-id order, 60 per step. An exhausted step returns `deferred` with a
cursor and the best match so far, not `unmatched`, and the next step resumes
there. A run takes up to 4 steps, then queues a follow-up job
(`companella:<id>:match:<cursor>`) and leaves the submission `analyzing`. A
deferred step never overwrites a stored match; if a fresh lookup cannot finish,
the stored match is used, with its reference OD re-read from the reference
file. A stored negative answer (unmatched or ambiguous) is not reused that way:
the index may have gained the chart since, so the fresh lookup's progress
replaces it and the lookup runs to its own finish. A missing reference file is
skipped, which is why a negative result is never described as exhaustive.

Rows are keyed by `(chart_sha256, matcher_version)`, and the matcher is version
3 (exact note sequence first, then head/tail candidates in beatmap-id order,
with the cursor and best match carried on a deferred row). A version 2 row is
read only when it is a match: the relationship it found still holds, while a
version 2 deferred row's cursor means something else and its negative answers
are looked up again. A version 3 answer, once stored, is read before it.

The matcher also records the upload's rate against each family member it
compared and matched (`member_rates_json`, `memberRates` on the score detail's
`match`, by beatmap id). The family index keeps no per-member time scale, so
this is how the preview tells which official play is the same effective play.
A member the lookup never reached (a padded member past a strict match) is not
in it.

Baked rate and runtime speed stay separate:

| File | Replay mod | Analysis rate | Speed vs reference |
|---|---|---:|---:|
| Original | NM | 1.0 | 1.0 |
| Generated 1.2× | NM | 1.0 | 1.2 |
| Generated 1.2× | DT | 1.5 | 1.8 |
| Generated 1.2× | HT | 0.75 | 0.9 |

The analyzers always see the exact uploaded file at the play's runtime rate. The
baked rate is display and deduplication only; multiplying it into an
already-retimed file would rate a chart nobody played.

## Analysis and the experimental preview

The preview is computed and served (`GET .../manage/preview`) but no page shows
it: `/companella` dropped the panel on 2026-09-23.

`analysis.ts` drives the existing engines: `computeMsd` through `dan/msd.ts`
(which keeps MinaCalc serialized against the job lanes),
`classifyChartWithCompanella` + `leanClassification` for the chart verdict, and
`computePlaySsrValues` from `player-skills.ts` for the SSRs at the goal measured
from the key presses (see "The key presses"). Nothing is reimplemented and no
client-supplied rating is read.

Two deliberate departures from the official chart pipeline: no star rating is
supplied (there is no official SR for an unsubmitted file), and no title /
version / creator is supplied. On an official chart those come from osu!; here
the uploader writes them, and a chart rating must not be movable by editing a
metadata line.

The cache key carries the chart SHA-256, runtime rate, mods, ScoreV2 flag, the
calibrated goal and the analysis version (`LOCAL_ANALYSIS_VERSION`). A family
id alone would be wrong. It closes with the stamp the play was rated under
(`importCalcStamp`): the keymode's engine (MinaCalc pin or Prism), the vibro
rules' revision, the keymode's rate-vibro check version and every version in
`IMPORT_CALC_VERSIONS` (classifier, LN skill, LN tail pass, vibro sections,
jack demand). `tests/companella-calc-versions.test.ts` fails when a calc
version constant is in neither that list nor its exemptions.

Vibro is decided the way the official pass decides it for a chart with no pp
behind it (`rateVibroVerdictWithoutPpTrust`). A
non-4K chart flagged vibro at 1.0x is unrated `chart_vibro`. Where the official
pass checks the rate (4K, and other keymodes away from 1.0x), an excluded
result is unrated `rate_vibro`, an adjusted one lowers the goal and LN goal with
`conservativeVibroAccuracy`, and an unreadable chart is `vibro_check_failed`.
A goal left at or under the calc floor is `accuracy_below_calc_floor`.

The stamp is per keymode. A vibro revision that moves some keymodes only is named
in `PARTIAL_VIBRO_REVISION` (`analysis.ts`), and the others keep the revision
before it; a revision not named there moves every keymode.

When the stamp moves, `engine-rerate.ts` rates every import on an old stamp
again, in every keymode it moved for, as the official sweeps re-rate osu! plays: local
charts on an old engine first, then the plays, with the goals they got on
arrival (a replay import's stored key-press targets, an entered play's entry,
a 6K-8K replay import's judgement counts), then each player's merge. Plays a
mod or keymode keeps unrated stay as they are, and so does a replay import with
no stored timing. A change to the replay timing itself
(`REPLAY_TIMING_VERSION`) is not reached: that needs the replays judged again.
A 4K analysis takes about 0.2s, 6K-8K under 0.1s, so a full pass over the
imports runs for a few hours on the Companella lane behind new submissions.

`preview.ts` reads the player's stored official ratings and retained evidence
from `player_skill_ratings` and computes a second aggregate over the same
evidence plus every live local import (read in keyset pages, no cap), using the
exported `selectMsdRatingPlays` + `aggregateSsrs` + `SKILL_RATING_SKILLSETS`.
It writes only `companella_rating_previews`. Each computation reserves its
generation atomically before it starts (a first reservation writes a
placeholder that reads as "no preview yet"), and a store under an older
generation writes nothing, so a slow older computation cannot overwrite a newer
one. The preview is version 3.

Each import takes its own rating slot, `companella:<family>:<effective rate>`
(`StoredPlaySsr.ratingSlot`, never set on an official play), which ignores the
ScoreV2 flag, so one chart at one rate counts once. Imports carry the raw
family key official plays carry, so the two-per-family cap counts both
together.

Evidence deduplication uses a versioned effective-play key:

```
keyCount | familyIdentity | (relativeRate × runtimeRate, 3dp) | sv1|sv2 | std|inv
```

where `relativeRate` is the upload's rate against the lowest-id family member
it matched, so a baked 1.2× file played at NoMod collapses onto the original
played at 1.2×, while two genuinely adjacent rates stay distinct. An import is
`already_counted_officially` when an official play that counts (not
rating-excluded, Overall above 0) sits on one of the members it matched, at the
rate the import amounts to on that member, with a goal at least the import's.
A better import counts instead and the official play leaves the preview's
pool, as in the merged rating (`skill-overlay.ts` keeps one play per slot, the
highest goal). Dan-only evidence does not stand in for an import.

Only charts the index recognises count, rate copies and padded copies included,
the way official ratings only take ranked and loved maps: a chart built to be
overrated would otherwise be the easiest way to move the number. A recognised
copy whose scroll speed differs from its original is left out too, because MSD
cannot see scroll speed and an easier-to-read copy would rate the same.
Everything else is still analyzed and shown per play.

Every ineligible play is explained: `analysis_pending`, `analysis_failed`,
`analysis_unsupported`, `vibro_excluded`, `vibro_check_failed` (the vibro check
could not read the chart), `under_review`, `completion_unconfirmed`, `relationship_ambiguous`, `chart_match_pending`,
`chart_not_recognized`, `scroll_speed_changed`, `already_counted_officially`,
`duplicate_effective_play`. "Your import did not
move the number" and "your upload failed" are different things and the page says
which.

`ratingPolicy` is fixed at `experimental_only`. Widening it is an owner
decision, not a config flag someone can flip by accident.

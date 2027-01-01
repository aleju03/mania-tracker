# Companella: skill credit

## Skill credit for regular players

An active Bancho account's eligible imports count toward its public skill
ratings, MSD, patterns and Dan, even when osu! has no official score for that
run. pp and the pp rankings stay official (simulated pp is only for restricted
accounts, below). In
particular, stable +V2 imports carry their actual `scoreV2Accuracy` into the
4K LN ladder's 97% bar; the stable-only accuracy fallback does not apply.

The rating is saved, as any player's is. The skills job keeps
`player_skill_ratings` osu!-only (it is also the job's working state between
runs and what the rating sweeps rebuild); for a player with imports, a merge
step (`skill-merge.ts`) folds them into that row and saves the result in
`companella_skill_merges`. Every skill surface reads the merged row: the
profile's Skills, plays list and Dan evidence, the skill and Dan boards, the
farm helper, teams and My data. The merge also records `player_skill_history`
(the skills job leaves history to it for such a player, so the two never
interleave) and rewrites the player's `unrated_plays` rows from the merged
plays. It runs as the skills job's last step after the Node compute, as a job
the follow-up queues after the native one, 30 minutes after an accepted import
(`companella_skill_merge`, player-skills lane), at once after an owner delete
or a review decision, and when a view finds the row out of date: its inputs
fingerprint (the official row's version and update time, and the imports'
review, deletion, analysis, price and chart-match state) moved, or 12 hours
passed. A view serves the saved row while the job runs; a read that sees an
import removed folds at once instead. `companella_skill_merge_seed:<store version>:<skills version>`
queues a merge for every player with imports once at boot, again after either
version moves.

An import placed on an osu! chart at another speed (a rate copy) credits that
chart's verdict at that speed, the one its page prints. While none is stored
the import's rating of its own file stands in: the merge job then rates up to
12 of those charts, hardest first, and folds again, and a view of the Dan
evidence queues the rest a few at a time.

The steps of one merge share what they load (`SkillReads` in `player-skills.ts`):
each chart's facts and each verdict are read once, and the second fold reads
again only the verdicts that were missing or stale.

The saved row is the imports' overlay, not the whole merged view
(`skill-merge-store.ts`): a play the fold took from the official pool is kept
as its index in that pool plus the fields the fold changed, imports are kept
whole, and chart facts and rate verdicts only where the database has none
(readers load both first). A read rebuilds the view from the pool the row
names by hash; when that pool has moved since, it folds again instead of
serving the row stale. Every write is checked to rebuild exactly. Such rows
carry `:overlay` after the store version; rows from before read as they are
and the maintenance pass rewrites them a few at a time.

`modes_json` carries the keymodes and, under `summary`, the totals and the
official pool's stamp when the row was written. A reader that lists no play
(the Skills summary, `readMergedSummary`) answers from that column while the
stamp still matches and never opens the payload; a row without a summary, or
one whose stamp moved, is decoded as before. A read that does take the plays
fetches the payload only when it has no decoded copy of the row.

### Plays in chunks

With `COMPANELLA_MERGE_CHUNKS` on, a fold saves the plays it holds whole (the
imports) in `companella_merged_play_chunks` instead of the payload, and the
payload keeps each one's address there (`skill-merge-chunks.ts`). Such rows
carry `:chunks` after the store version. A chunk row holds about a hundred
plays as two cells: `heads`, the fields a list ranks and filters by (chart,
keymode, rate, ratings, tags, time), and `bodies`, the rest, packed 32 plays
at a time with the fields that only repeat another left out. Chunks are grouped by keymode and by whether the play is on the
rated list, and a play goes to the chunk its identity hashes to, so a new
import rewrites one chunk and a fold that changed nothing writes none. Every
write is checked to rebuild the fold's plays exactly; one that does not keeps
its plays in the payload.

Readers then take only what they show, and a chunked row is never kept
decoded in memory:

- The Skills summary: `modes_json`, as above.
- A plays list of a keymode with 1,000 or more rated imports: the cohorts the
  fold saved in `companella_merge_results` (`plays:<keys>`), which are each
  axis's 200 plays in either order and the turned-away plays. A cohort names
  an import by its chunk address and holds an official play whole, so the read
  takes the chunks its page's plays sit in and nothing else. A link to one
  play, which may sit outside the cohort, reads as the next line says.
- Any other plays list and the farm helper's anchors (`readMergedPlays`): the
  payload's lists, the official plays, and the heads of one keymode. The list
  is ranked from those (the payload also saves which rated plays the MSD
  ratings count, `msd`), and only the page's plays are completed from their
  bodies.
- The Dan evidence and the My data tiles: answers the fold saved in
  `companella_merge_results` (`skill-merge-results.ts`). The job computes each
  keymode and side's evidence lists, every clear, turned-away and waiting play
  already rendered but for its play, and the tiles summary; a read cuts its
  page from the lists and reads the plays that page prints. These show what
  the last fold saw, as the row's keymode ratings do. An evidence open that
  finds chart verdicts missing queues them as before, and a merge 15 minutes
  later that reads them in. A keymode with no saved lists is worked out from
  the plays as before.
- A job, and the restricted Unrated tab, read the whole view from the chunks.

The same table holds the parts of a chunked row no page read wants: the
fallback chart facts and verdicts (`fallbacks`) and a gone account's Activity
plays (`activity`). Chunks and results are written in the row's batch and
deleted with it by a trigger. A read that finds the row rewritten between two
of its statements starts over.

Every build since the switch was added reads both forms. A build from before
it takes a `:chunks` row for out of date and folds on each read, so the switch
goes on only once this build has settled, and stays on across a rollback no
further than it. With it on, `companella_skill_merge_chunks_seed:v1` queues a
merge for every row still in the old form, behind everything else in the lane;
rows in the old form keep serving, through the decoded copy, until theirs
lands. Measured on the local snapshot (`local-notes/merged-plays-rows`): the
largest view took 4.3 s to decode and held 28 MB; from chunks a plays list for
it takes about 0.2 s and holds nothing afterwards, and the rows take about 1.7
times the bytes.

`skill-overlay.ts` reads accepted, completed native imports with clear review
state, while the integration admits that account. It shares import placement
and analysis validation with `restricted-profile.ts`: an exact official file,
a verified clean rate copy, or a chart osu! does not have at all (below) can
contribute; pending, unsupported and vibro-excluded plays cannot. Existing
OD, EZ, chart eligibility, accuracy, family limits and quorum rules still
apply.

A merge reads the player's chunks first and keeps each one that gives back
exactly the plays its new one would hold; only the others are packed, and each
of those is unpacked and compared before it is saved. The save and the reads
before it give up the thread between steps (`shared/turns.ts`), and a player's
merges run one at a time.

### Charts osu! does not have

An import counts on a "local chart" (a 7K BMS convert, say) when its chart is
neither the exact file of an official map (priced on one, its md5 in
`beatmap_osu_files`, or the checksum of the beatmap the file names) nor a copy
of one: the stored match is exactly `unmatched_in_index` at the current
matcher version. A match the index found but the play cannot be placed on (a
padded copy, an ambiguous or deferred lookup, a copy with a gameplay setting
changed) stays unsupported, since those are edits of official maps. The chart
must parse as native mania with a key count the imports rate (1K-10K).

A cut of an official chart stays unsupported too: a stretch of its notes at
one speed, with at most the padding allowance of notes changed inside it
(`excerptOf` in `features/chart-excerpt.ts`). The matcher compares whole
charts, so it finds nothing for a section a player cut out to practise.
`local-chart-cuts.ts` compares the chart against the cached mania
difficulties of its key count in the set the file names, else in the sets
with its title and artist (those only pick the files; the notes decide), and
stores the answer on `companella_local_charts` (`cut_of_beatmap_id`, 0 for
none, at `cut_check_version`). It runs before a chart's analysis, and the
backfill's `cut` phase checks charts imported before it and queues their
owners' merges. Official files the site has not cached are not fetched, so a
cut of one of those still counts.

`local-charts.ts` analyses such a chart at 1.0x through the function the
official chart analysis uses (`analyzeChartText` in `chart-analysis.ts`):
MinaCalc through `dan/msd.ts`, the classifier and lean classification, the
tail pass, the hybrid LN sections and note BPM. As with the per-play analysis
it is given no star rating and no difficulty name. The result goes to
`companella_local_chart_analysis` (keyed by chart sha256 and
`LOCAL_CHART_ANALYSIS_VERSION`, with the chart's topology, head and tail keys);
nothing is written to `beatmap_chart_analysis`, `beatmap_chart_families`,
`map_search_index` or `beatmaps`. The job (`companella_analyze_local_chart`,
on the `analyze-chart` lane) is queued when an import on an unmatched chart is
accepted, and `companella_local_chart_backfill`, seeded at boot, queues it for
charts imported before. Until the analysis is stored the play is pending, not
unsupported; a chart that cannot be read as a ratable mania file settles as
unavailable and its plays stay unsupported.

An import on a chart osu! does have queues that chart's own official analysis
when it has none (`enqueueImportChartAnalysis`, both pipelines in `process.ts`):
an import is often the first the site sees of a map, and a chart with no
analysis has no pattern tags to file a play by and is not in map search. It is
the official chart's file that is read, from `beatmap_osu_files` or osu!, never
the uploaded one, and nothing of the play is written with it. Charts imported
before that are queued once by the backfill's `official` phase, which merges
their players when the analyses have landed (an analysis landing does not make
a saved merge out of date).

The chart stands on a synthetic negative beatmap id, `-(first 6 bytes of the
sha256 + 1)` (`localChartBeatmapId`); any beatmap id below 0 means a local
chart. The play counts at its runtime rate, with the chart's facts (pattern
tags, dan columns, OD, length, vibro) built from the local analysis by the
same conversion an official analysis row goes through
(`chartSkillInfoFromAnalysisRow`). Other rates credit the import's own
verdict at that rate. Families are drawn per player at read time: that
player's local charts sharing a topology, head or tail key are one family,
`local:<smallest sha>`, so a reupload with a few extra notes falls under the
ordinary two-per-family MSD rule and the Dan family rule instead of filling
new slots. A group whose charts are near copies of one official chart (any
speed, at most the padding allowance of notes changed, moved, added or
removed: `nearCopyFamily` in `rate-copy-speed.ts`) takes that chart's family
key instead, so a play on an edit and a play on the official chart count once.
The key is looked up when the chart is analysed and stored on its analysis row
(`near_family_key` at `NEAR_FAMILY_VERSION`); the backfill's `near` phase
fills it for charts analysed before, and queues the owners' merges when it
moves. It only groups plays: the chart is still rated from its own analysis,
and an upload never joins the official family index.

The Skills plays list, Dan evidence and restricted profiles read the chart's
own title, artist, creator and difficulty name, the art of the set the file
names (never linked), and no leaderboard status; a list row carries the
`importId`. The feed's `companella` mark carries `localBeatmapId` for an
import with no official beatmap and no `reference`.
`GET /api/companella/local-charts/<id>` (public rate bucket) answers
`{ entry }` in the map search entry shape, built with the index's own
derivations: status `local`, set id 0, no play count, ranked date, other
difficulties or rate sweeps; 404 without a stored analysis.
`GET /api/companella/local-charts/<id>/file` (public costly bucket) answers
`{ content }`, the chart's `.osu` text, for the map card's chart preview,
which plays it without audio; same 404. `/api/chart-analysis` and `/api/chart-analysis/rate` take the
negative id too and read the chart from the integration's storage; a rate
answer is kept in a small in-memory cache, since no official table may hold
it.

Retained osu! plays and imports are folded together through the ordinary skill
fold, MSD and Dan alike. For MSD one chart/effective rate is one slot. When
an import and an osu! play are the same run (same slot, and the same six
counts, read from osu!'s lazer names or the import's stable ones, or failing
counts on either side, dated within 5 minutes), the import
is the one rated, since its accuracy is read from the key presses where osu!'s
copy only has the counts to estimate from; osu!'s copy moves to the Dan side.
So a play that arrives from the app first and from osu! hours later is never
counted twice and keeps its number. The band in "Timing for official plays"
still clamps the stored official row; it does not apply here. Otherwise one
play per slot rates, the highest goal across both sources, as the official
compute keeps them, since the app sends every attempt; the rest, and sub-floor
imports on a slot that rates, reach Dan only. A merged keymode keeps the
stored row's engine stamps, so a row a version bump has not recomputed stays
held back by the same gates. A keymode no import rates into keeps its stored MSD as
computed; only its Dan comes from the fold. For Dan the ordinary rules apply. All attempts reach Dan selection, so the best Dan accuracy wins even
when another attempt has a higher MSD value. One chart/effective rate counts
once across official plays, imports, ScoreV1/ScoreV2 and verified rate-copy
family members. Existing official course credentials remain in the fold.

The overlay supplies the profile's skill summary, the Skills plays list, Dan
evidence, and the skill and Dan leaderboard columns, including tracked players
with no official skill row yet.
Profile reads use the existing read workers and inspect current eligibility;
Dan boards pick up changes on their normal five-minute rebuild. Excluding or
deleting an import removes its contribution on the next fresh read, and
Restore makes it eligible again. Existing imports need no reprocessing.

Dan course and practice-chart credentials count imports the same way. A listed
import on a registered course's exact file (its pinned checksum, else the
site's copy of the map) is read as a course pass beside the osu! ones
(`DanClearSources` in `features/dan-courses.ts`), by the overlay, by a
restricted profile (imports alone) and by the `/rankings` Clears board.
A DA import on a practice chart's OD variant counts by the official rule
(DA set to the reference's OD, HP at or above the upload's), though the play
itself stays unrated. A practice chart also counts on any imported file with its notes, as osu!'s
plays do, including an upload the site never cached: each stored chart gets
its practice-chart fingerprint (`companella_local_charts.dan_skillset_fingerprint`,
checked against the registry `dan_skillset_stamp` names) when stored, and the
maintenance sweep checks older charts. A full course counts the same way on an
exact copy (same notes, OD and HP; see "Course clears" in `docs/features/dan-estimates.md`),
credited under the listed upload; a cut or edited re-upload does not.
`player_skill_ratings` reads osu! plays only; the merged rating takes the
app-passed courses in. A clear opens as its import on the score card.

Nothing official is written. `player_skill_ratings`, pp, score ingest, snipes,
pp and rank goals, and packs (card snapshots included) keep reading osu! plays only; dan and
rating goals read the merged rating and per-map goals count a listed import on the map, both
settling after each merge job; skill
history records the merged rating (see "Skill credit for regular players"). Their imported replays follow the rules under "Privacy".
Restricted accounts retain their existing separate profile/pp window (see "Simulated pp for restricted players").

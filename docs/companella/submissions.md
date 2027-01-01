# Companella: submissions and checks

## Submitting a play

Metadata first, files second, completion third.

`POST /submissions` reserves an idempotent submission from a manifest carrying
only digests and lengths. Identity-setting fields (`user_id`, `username`,
`accuracy`, `msd`, `beatmap_id`, `mods`, …) are **rejected**, not ignored: a
field we would have to distrust is better refused than silently accepted.

`game_client` is `stable` or `lazer`. It only names what the client is about
to send: processing reads the game from the replay's version field, and a
manifest that names the other one is rejected (`game_client_mismatch`). `etterna`
is the third (see "Etterna plays"): its replay is a stable-format file, so
only the manifest can say Etterna.

The response says which assets the server still needs. `needs_beatmap: false`
is answered only when the exact bytes are verified to exist and are reusable by
this account, with the stored chart's sha256, md5 and length all equal to the
manifest's. A metadata row, a matching family, or a beatmap id is not a file.
The receipt read, an asset `PUT` and completion re-check the same way, so a
chart that arrived since the reservation is no longer asked for. None of this
calls osu!.

Concurrent reservations under one idempotency key return the one stored row
(`created: false` for the others). A quota or incomplete-cap refusal first
re-reads the key, so a retry that lost the race gets the receipt instead of a
`429`. Reservations in `awaiting_assets` whose `expires_at` has passed no longer
count toward the incomplete cap.

`PUT …/replay` and `PUT …/beatmap` take raw bytes. No base64, no gzip, no line
ending or BOM rewriting: the digests were taken over exactly these bytes, and
the `.osr` header's MD5 is over the chart's original bytes.

`PUT …/{replay|beatmap|replay-v2}/parts/{offset}` takes the same bytes in pieces of up
to 16 KiB, for clients on networks that stall a connection after its first
~16 KB. Pieces wait in `companella_upload_parts` keyed by offset (resend
replaces, overlap is fine, at most twice the declared length is held). Once
they cover the file from 0 it goes through `putSubmissionReplay` /
`putSubmissionBeatmap` like a whole upload, and the pieces are dropped unless
that answer was a quota refusal. The expiry sweep drops pieces of submissions
no longer awaiting assets.

`POST …/complete` first checks that the replay and the chart are still there:
the registry rows must be committed, the chart's md5 and length must match the
manifest, and a HEAD on each object must find it (a storage error other than
"not found" answers 5xx and changes nothing). A missing one sets
`needs_replay` / `needs_beatmap` back to true and answers
`409 assets_missing`, so the client sends it again. Then it transitions the row
durably and enqueues. If the enqueue is lost to a crash the row stays `queued`
with `enqueued = 0`, and the maintenance sweep picks it up. A completion never
means "analyzed". A repeat completion returns the receipt as it stands and only
enqueues where that helps: a `deferred` submission runs its retry now, and a
`queued` one whose enqueue was lost is enqueued again. It leaves a submission
that is `validating` or `analyzing` alone, `updated_at` included, so a client
repeating it cannot keep pushing back the stalled-run sweep.

Three separate deduplications:

1. **Delivery**: same owner + idempotency key + manifest returns the same
   submission. A conflicting manifest under one key is `409`.
2. **Same play**: a versioned fingerprint over parsed score facts and the
   canonicalised input timeline, enforced by a partial unique index. Its
   limitation is the mirror image (two genuinely different plays sharing every
   fact would collide), which is why it gates credit and never deletes data.
   The replay's own stored hash is untrusted metadata and is not used.
3. **Rating evidence**: see the preview section.

### Processing retries

A run that fails on something a later run might not repeat (storage, the calc
workers, the database) sets the receipt to `deferred` with
`processing_deferred` ("Processing hit a temporary problem and will be
retried.") and rethrows, so the job queue retries it after 1, 2, 4, 8 and 16
minutes. The error itself goes only to the `companella_submission_failed` log
line, never to the receipt. The sixth attempt
(`COMPANELLA_PROCESS_MAX_ATTEMPTS`) settles it: `rejected` with
`processing_failed` ("Processing kept failing, so this play was not imported.")
and any score it inserted is withdrawn. A calculator outage
(`failed_retryable`) is retried the same way; on the last attempt the play is
kept, unrated as `analysis_failed`. `/companella` re-reads deferred rows every
30 seconds rather than at the 4-second pace of rows still moving.

Every re-run (restart, lost lease, retry, lookup continuation) resumes from the
submission's own score: `insertLocalScore` hands it back instead of calling it a
duplicate, timing and analysis rows are upserts on the score id, and per-score
security events are recorded once (their detail carries `localScoreId`). Each
stage re-checks the installation and the score before it commits, and every
state change is conditional on the row still being in flight, so a revoked
installation's submission ends `rejected` with `installation_revoked` (its score
withdrawn) and a score the owner deleted mid-run is never written back.

A withdrawal (`processing_failed` or `installation_revoked`) settles the receipt
first and removes the score only if the receipt now says so: a second run that
accepted the play first (after a lost lease, the reclaimed run and the original
can overlap) keeps its score. The owner's preview is then recomputed, because
another import's recompute may already have counted the score. If the delete
fails, the job fails too, and the next run finds the rejected receipt and
finishes the withdrawal.

The maintenance sweep re-queues a `queued`, `deferred`, `validating` or
`analyzing` submission nobody has touched for an hour, which covers a job
cleared from the admin page, including one that failed before its first
transition and so left the row `queued`.

## Validation

`process.ts` runs as a queued job, never on the request path.

- Raw replay bytes match the manifest's length and SHA-256.
- The stored chart's MD5 equals the manifest's (`beatmap_checksum_mismatch`
  otherwise), and the `.osr` header's beatmap MD5 matches the manifest and the
  **raw bytes** of the stored chart.
- Header strings are capped before they are decoded: player name 64 bytes,
  beatmap and replay checksums 32 characters of hex, life bar graph 1 MiB. Over
  a limit is `replay_header_too_long` ("This replay's player name is too
  long."); a checksum that is not hex is `replay_malformed`.
- Ruleset is mania; the chart is native mania and parses.
- A client's play was made at most 72 hours before its submission was reserved
  (`MAX_REPLAY_AGE_MS`), by the replay's own timestamp; older, or with no date,
  is `replay_too_old`. Site-made installations (`ADMIN_CLIENT_IDS`) and local
  imports are exempt.
- LZMA output is bounded three times: declared dictionary size, declared output
  size, and the actual emitted byte count. The frame budget is spent on the
  declared size *before* decoding, because the decode allocates per frame.
- Large integers (online score id, timestamp ticks) stay `bigint` / decimal
  strings. A JS number would round a stable score id.
- The replay's version field says which game wrote it: 30000000 and up is
  osu!lazer. A lazer replay carries its score details after the frames, as
  LZMA-compressed JSON, and the mods are read from there, since the header's
  bitmask has no bit for most lazer mods and no room for a custom speed. The
  block is capped at 64 KiB compressed and 256 KiB decoded, 32 mods, 16
  settings per mod; a lazer replay without a readable one is
  `replay_malformed`. The file's game has to be the one the manifest named.

Then three separate verdicts, none of which is "verified":

| Verdict | Values |
|---|---|
| Identity | `name_matches_account`, `name_mismatch`, `identity_unresolved` |
| Completion | `consistent_with_completed_play`, `incomplete`, `unknown` |
| Analysis | `supported`, `unsupported`, `pending`, `failed_retryable` |

Completion is the judgement total against the chart's object count: stable
awards one judgement per mania object, holds included. Under ScoreV2 a hold is
judged at its head and again at its tail, so the expected total is notes plus
holds there, and osu!lazer always judges that way. A count *above* the expected
total is `unknown`, not a pass.

Identity compares the replay's player name to the account's, through a
conservative normalization (case folding plus osu!'s space/underscore
equivalence), and is recorded only. It holds nothing and leaves nothing out of
the preview or a restricted player's public plays: a play from an offline or
private-server client carries that client's name, and the name is one editable
header string, so it proved nothing about who played. The original header is
kept rather than rewritten to the token owner. The comparison reads the cached
`users` row, never an osu! API call per upload.

Mods:

| Class | Mods | Outcome |
|---|---|---|
| Rejected | AT, CN, RX, AP, TP | submission refused (`automated_play_mods`) |
| Contradictory | DT or NC with HT, EZ with HR, NF with SD or PF, HD with FI, two key mods | submission refused (`contradictory_mods`): stable cannot produce them, so the header was edited |
| Stored unrated | RD, key conversion, CO, unknown bits | accepted, explicit reason |
| Supported | NF, EZ, HD, HR, SD, PF, DT, NC, HT, FL, FI, MR, V2, TD, SO | analyzed; the judge flips a Mirror play's columns back, and its ratings read the original chart as the official pipeline's do |

An unrecognised bit is never read as NoMod. Playback rate and hit windows come
from the header mods, and `replay-rate.ts` checks that rate against the frames
(see "The key presses").

osu!lazer mods, in lazer's own acronyms (`classifyLazerMods`):

| Class | Mods | Outcome |
|---|---|---|
| Rejected | AT, CN | submission refused (`automated_play_mods`) |
| Contradictory | two of DT, NC, HT, DC; EZ with HR; NF with SD or PF; SD with PF; HD with FI; HO with IN; one mod twice; two key mods | submission refused (`contradictory_mods`) |
| Stored unrated | what the rules of osu! scores refuse (NR, WU, WD, AS, IN outside 4K and 6K to 8K, HO or IN from before they made the chart they make today, DA under both the chart's OD and the ladder's OD floor), RD without its seed, a speed outside the rate mod's slider | accepted, explicit reason |
| Supported | NF, EZ, HD, HR, SD, PF, DT, NC, HT, DC, FL, FI, CO (Cover), MR, CL, CS, AC, MU, HO, IN, DA, RD, DS, key mods, any acronym not named above | analyzed |

Which mods count is one rule for osu! scores and imports, `playModRules` in
`src/skills/rules.ts` (`native/crates/skills-core/src/mods.rs`): change it there and both follow. `validation.ts`
only adds what the file itself can fail: automated play, mods the game cannot
combine, and a shuffle the replay judge cannot rebuild (stable's RD and CO
always, for want of a seed or a second stage). Key mods and Dual Stages do
nothing on a mania map in lazer.

A Difficulty Adjust play is judged, rated and held to the dan OD floor at the
OD it set, up to 15 with extended limits, whatever its file says. Its dan is
the stored verdict at that OD, which the merge computes when it is missing;
one on a chart osu! does not have credits none, as with Hard Rock.

Hold Off and Invert rewrite the notes, so such a play's completion and rating
read the chart the mod makes (`played-chart.ts`), the same one an osu! play
under it is rated on; the replay judge applies the mods to the notes itself.
The play keeps a slot, a dan verdict and chart facts apart from the plain ones.
Both mods used to make another chart: Hold Off added notes at the ends of
holds until 2023.908.0, and Invert read the ends of holds as notes until
2025.316.0, so older plays stay unrated (Invert's only where the chart has
holds). `mod-recheck.ts` is the one-time pass, seeded at boot, that rates the
lazer imports stored before their mods counted (`companella_mod_recheck_done:v1`).
It runs a few seconds at a time and stands aside while players' skill updates are
behind (`jobs/job-waits.ts`).

A lazer rate mod is rated at the speed it was set to (`speed_change`, 1.01 to
2.0 for DT and NC, 0.5 to 0.99 for HT and DC, rounded to 0.01), else its
default. A lazer play is stored with `game_client = 'lazer'` and is shown on
lazer's accuracy and grade; the public feed gives its row no legacy total,
which is how the site tells a lazer row from a stable one.

`mods_json` keeps the acronyms; `lazer_mods_json` keeps lazer's mods with
their settings as the replay carries them. The feed puts Difficulty Adjust's
settings back on its mod, which is how a practice-chart credential reads the
OD a DA play was set to. Lazer rows stored before the column get it back from
their replay in the maintenance pass (`fillLazerModSettings`, DA rows only).

Only 4K to 10K is judged and rated (`isImportRatedKeyCount`). 11K and wider are
stored unrated as `keymode_unsupported`, without judging, a timing row or a
header review.

### The key presses

The header's six judgement counts are editable numbers, and they depend on the
OD written in the chart file, which is editable too. So nothing is rated from
them. `replay-timing.ts` decodes the frames the way the replay viewer does and
runs the shared judge over them, which pairs every press with its note. Each
note is then scored on Etterna's Wife3 curve from how many real milliseconds it
was off (a press osu! judged a miss still scores its offset when it is under
Wife3's 180 ms, as in Etterna; only a note nobody pressed scores the full
-2.75), giving the two targets the count calibration was fitted to
(`docs/wife-calibration.md`): press/hold Wife3 (taps and heads, minus 2.25 per
failed hold) and LN action Wife3. `goalsFromMeasuredWife` applies the same caps
and 0.8 floor as `calibrateScoreForMsd`. A play whose presses cannot be judged
is not rated; it never falls back to the header.

A lazer replay is judged by lazer's rules: its own windows (stable's under
Classic), scaled by the rate so they stay the same in real time, and a hold's
head and tail judged apart. Wife3 reads the same real milliseconds either way.

The judge reproduces stable's judgements very closely but not exactly, so a
disagreement never rejects a play. It goes to review (`quarantined`, plus a
`judgements_disagree_with_inputs` security event) when the header's accuracy
and the judge's differ by at least 1 percentage point *and* 3 judgements' worth,
in either direction: a header worse than its own inputs means the inputs were
edited. The header's counts stay what is displayed, since they are what the
player saw.

A run can arrive twice at two speeds: a player who moves an install from lazer
to stable and back carries the lazer plays through stable's score file, which
has a bit for DT, a bit for HT and no speed, so a play at 1.2x comes back as
plain DT and a Daycore play with no mod, and the app sends both records. The
mods are part of the fingerprint, so both are stored. `stable-copies.ts` reads
them as one run when one player has them on one chart, dated the same
millisecond, with the same six counts. Where the speeds differ, the stable
copy faster or slower (a 0.85x play comes back as HT, 0.75x), the lazer record
is the run as played, and the stable copy goes to review (`quarantined`, plus
a `speed_differs_from_lazer_copy` event naming the lazer play and both
speeds), whichever of the two arrives second. Its waiting name and ban holds
are removed with it, as a decision by hand does, so releasing those cannot
count it again, and it is decided once: a copy an admin clears stays cleared.
Two records at one speed share a rating slot and already count once. A
damaged stable copy with no lazer record beside it reads as an ordinary play
and is not detected; the speed check below is all that can list it. The
input check holds part of these copies on its own, since judging the presses
at the wrong speed's windows can move the accuracy past its threshold.

The threshold came from the audit cache: 7,156 stable replays up to 10K never
differed from their headers by more than 0.62 points (p99.9 0.40), and the
backend path flagged none of 6,137 of them (2026-09-22, script in
`local-notes/companella-timing-check/`). 18K replays all read as misses in the
judge, which is one reason only 4K to 10K is judged at all. On 39 osu!lazer
replays (4K and 7K, clients 2025.710 to 2026.804, speeds 1.0x to 1.5x) the
largest gap was 0.034 points, and the measured press goal sat a median 0.002
above the count estimate for the same play (2026-10-01, scripts in
`local-notes/companella-lazer/`).

Presses that hit nothing are not checked. An early press inside a note's miss
window misses it, in the game and in the judge alike, so a replay that mashes
every key reads as misses (and a header claiming otherwise goes to review as
above), while tapping along in a break costs nothing in either.

The playback rate comes from the header's mods, so a NoMod replay with the DT
bit set would be judged with its offsets divided by 1.5 and rated at 1.5x.
`replay-rate.ts` reads the real rate from the frames instead. Stable writes a
frame on every key change plus idle frames on a 60 Hz real-time clock that
catches up rather than resetting, and frame times are song time, so the idle
gaps average 16.67 ms x the real rate: 25 under DT, 12.5 under HT. The check
pools gaps with no key held between the first and last key change into 2 s
windows (3 to 100 ms, gaps under 0.3 of a window's median dropped as split
ticks, at least 12 per window, at least 5 windows) and takes the median of the
window means. Measured over claimed rate:

| Verdict | When | NoMod claim | DT/NC claim | HT claim |
|---|---|---|---|---|
| `claimed_rate_too_high` | below 0.80, or 2+ windows and a third of them below it | flagged | flagged | flagged |
| `inconclusive_low` | 0.80 to 0.90 | flagged | flagged | - |
| `too_few_windows` | fewer than 5 windows, and the held-key fallback does not confirm | flagged | flagged | - |
| `frame_locked` | the 5th percentile gap is 0.85 of the clock or more: a game at or below 60 fps, whose clock reads its frame rate | - | flagged | - |
| `consistent` | 0.90 to 1.10 | - | - | - |
| `claimed_rate_too_low`, `inconclusive_high` | above 1.10 | - | flagged | - |

A claim slower than the real rate gains nothing, so HT is never flagged. When too few released gaps exist (dense or
hold-heavy charts), gaps with one unchanged key state are tried instead; key
repeat makes those read fast, so they may confirm a claim and never count
against one.

A rated stable play whose measured rate is under 0.80 of the claim is held for
the admin (`slowed_play` in `companella_name_holds`, `readsSlowed`). The share
of slow windows alone does not hold one: that and unrated plays are where honest
mashes land, as constant presses leave few idle frames (0.82 on a 14 second one).
A play from before February 2025
that reads 1.015 to 1.11x is not held either: it may be an osu!lazer play carried
into stable's files, from when lazer's clock ignored the speed (below). In 459,000
imports 30 plays were that and nothing else spoke against them; the 18 the rule
does hold were all held by the other checks already (2027-01-01). A client with custom
rates writes only DT, so its plays at other speeds are held as well.

Any other flag holds nothing back: the play keeps its review state and counts like any
other. The verdict is stored on the timing row as `rate_check_json` (with
`suspicious`), the owner's copy of the timing leaves it out, and no security
event is written, so the player never sees it. Each flag logs
`companella_rate_suspicious`, and `/admin/bridgers?tab=flags` lists flagged plays
(backend `GET /api/admin/companella/rate-flags`, admin token) with Exclude and
Restore actions that go through the review route. Player names open their
moderation details in the Players tab.

Measured 2026-09-22 on 7,514 cached stable replays (6,183 NoMod, 758 DT/NC,
573 HT, clients from 2015 to 2026) and re-checked by a second, independent
implementation over 1.8M cut segments of 10 s to 2 min. No honest replay read
slower than its claim. Every NoMod replay relabelled DT, and every HT replay
relabelled NoMod or DT, was flagged. Honest plays flagged: 21 of 6,176 NoMod (17
unreadable, 4 steadily at 0.85, which looks like a slowed game clock), 44 of
757 DT/NC (41 unreadable, 3 frame-locked), none of 573 HT (scripts in
`local-notes/companella-anticheat-check/rate/`). It is a tripwire, not proof:
respacing the idle frames defeats it.

osu!lazer records on the same clock, each gap rounded to a whole millisecond,
so the same check reads a lazer replay against the speed its rate mod was set
to. The 39 lazer replays above (30 at 1.0x, 9 between 1.05x and 1.5x) all read
`consistent`, at 1.02 to 1.04 of the claim. A lazer speed moves in steps of
0.01, and a claim within 10% of the real rate reads as consistent.

Older releases differ at a changed speed (`lazer-history.ts`). Before 2025.118.0
the 60 Hz clock ignored the speed, so the frames read about 1.0x whatever was
played: the verdict is `unscaled_clock`, never flagged. Before 2023.908.0 the
hit windows ignored it too, so those plays are judged by the windows of 1.0x.
Six such DT plays went from 2.2 to 7.7 points off their header to 0.4 at most.
The replay names its release since December 2023; without one the format number
decides, and within 30000003 the day of the play. Rows
checked before 2026-10-01 carry `not_stable` for a lazer header, which the
check did not read then.

### Etterna plays

Hashi sends Etterna plays as Etterna plays (`game_client: "etterna"`), not as
osu! ones. The chart is an `.osu` Hashi converts from the Etterna chart (notes
at Etterna's times, rolls as holds, OD 8 as a placeholder, and the mines in
an `[EtternaMines]` section of `time,column` lines that osu! and the site's
other parsers skip), stored as a local chart. The replay is a stable-format `.osr` built from
Etterna's input log, frames in chart time, mirror undone, header counts
Etterna's judgements at the played judge (W1 to W5 in geki, 300, katu, 100,
50). Shuffle and other note-changing mods are never sent.

- **Manifest.** The `etterna` block is required on an Etterna manifest and
  refused on any other (`invalid_etterna_block`): `rate` (0.05 steps, 0.7 to
  3.0; an `.osr` can only say DT or HT), `chart_key`, `score_key`, `wife`,
  `judge` (1 to 9), `holds`, `mines_hit`, `etterna_version`. Its rate,
  score key and mines hit join the idempotency hash; other manifests keep
  their old form. The header's mod bits must be empty or the chart's own key
  mod (`etterna_header_mods`), and a lazer-format file is
  `game_client_mismatch`. Presence and live spectating stay osu!-only.
- **Etterna's replay file.** `etterna.replay_v2` (gzip, base64, up to
  2,000,000 characters) is Etterna's per-note record of the play. A long
  play's string outgrows the 16 KB manifest, so the reserve route reads an
  Etterna body up to that string plus `COMPANELLA_MAX_JSON_BYTES` for the rest
  (the site proxy carries 2 MiB + 64 KiB on reserve), for the clients that
  send it inline. Newer clients name it as `etterna.replay_v2_file: { sha256,
  byte_length }` (capability `etterna.replay_v2_upload`, at most 1.5 MB, never
  with the inline string) and upload the gzip bytes to `…/replay-v2`, whole or
  in parts. `needs_replay_v2` is read off the manifest, not a column: the
  verified bytes are written back into `manifest_json` as `replay_v2`, so
  processing reads both forms the same way and the idempotency hash does not
  change.
- **Judge** (`etterna-judge.ts`, following Etterna's `Player::Step`). A
  press takes the nearer of the closest unjudged note or mine before it and
  after it in its column: the later on a tie, never a mine already passed,
  and "before" measured from the press rounded to its row (1/48 beat). It
  does nothing when that target is out of reach (180 ms for a note, 75 ms for
  a mine), so a press on a mine is not used on the notes around it. W1 to W4
  are J4's 22.5/45/90/135 ms times the judge's scale (J1 1.5 to J9 0.2),
  capped at 180; anything else inside 180 ms is a W5 at every judge; all in
  real time. A mine is hit by a press within 75 ms or by a key held as it
  passes. While a hold in the column runs (head passed, tail not yet), a
  press judges a tap only within 135 ms of it. A hold's head is a tap and its tail is not judged: it is let go
  after 250 ms up (real time, not scaled), and missed with its head. Wife3
  per head, -4.5 per hold let go or missed, -7 per mine hit, over 2 a note.
  A chart without the mines section is judged without mines and takes
  `mines_hit` as sent. Etterna picks the note at the moment it processed the
  press, a millisecond or so after it, so a press within about a millisecond
  of halfway between two targets can go the other way (on the first real
  plays: 85.30 vs Etterna's 85.262, 98.185 vs 98.1855, 94.644 vs 94.645). Presses pair at
  the played judge; the rating reads the J4 re-score, as Etterna's
  SSRNormPercent does, and the site shows Wife3 at the played judge. The
  header-vs-frames review check compares the header with the played-judge
  counts. The sent `wife`, `holds` and `mines_hit` are stored, and only `mines_hit` is ever used (as above); a Wife3 gap
  over 0.5 points is logged (`companella_etterna_wife_disagrees`).
- **What the replay file settles.** Three things a client has got wrong, each
  of which held honest plays (279 of 672 by 2026-12-18). The player's global
  offset: Etterna logs a press at the chart time less
  `GlobalOffsetSeconds * rate`, so frames written without adding it back sit
  one constant from every recorded hit. The constant is read off the hits
  (at least 50, 98% of them backed, at most 500 ms real) and taken off the
  frames before either judge reads them. A press on a key already down
  (`double setup`, two keys on a column): Etterna judges it and key states
  cannot show it, so a recorded hit inside a held press puts one back, for at
  most 1% of the hits. The judge: `Preferences.ini` lags the running game, so
  when the recorded offsets do not give the sent counts at the named judge,
  the judge whose windows do is taken. No judge is wider than J4, as in
  `Player::GetTimingWindowScale`. `etterna_json` keeps `pressShiftMs` and
  `restoredPresses` when there were any, and `sent.judge` as named. A client
  that corrects these itself is read the same: there is nothing left to take.
  Edited files still go to review: all 672 plays with every offset halved,
  jittered by 15 ms, cut to 10 ms or 5% of them made perfect were held.
- **Stored.** `game_client = 'etterna'`, `runtime_rate` from the manifest.
  The osu! count and accuracy columns hold the same presses judged by osu!
  stable at OD 8 (`ETTERNA_OSU_OD`, whatever the file says), so the dan bars
  and Prism read an Etterna play in osu!'s currency: J4's windows are wider
  than OD 8's and its own counts would read high. `etterna_json` keeps Wife3
  (J4 and played judge), the judge, Etterna's counts, holds, mines, keys and
  what Etterna sent. The timing row's press target is the J4 Wife3, so the
  re-rate reads it as for any import.
- **Not read.** No idle-frame rate check (Etterna's log has no 60 Hz clock), no
  pp, no official timing pairing, no Map Scores board. Etterna plays count
  toward dan and skill ratings like other imports.

## Timing for official plays

The one place an import reaches an official rating. A Bancho play's skill
ratings normally run at an accuracy estimated from its six counts
(`calibrateScoreForMsd`). When the player also sent that run through
Companella, the replay's measured timing stands in for the estimate; osu!
still decides that the play exists and counts.

- **What is stored.** After an import is accepted, `process.ts` writes a
  `companella_official_timing` row (columns of the play's own row, see "How a play is stored") when the chart is the exact file of an
  official map (`resolveExactBeatmap`), the review state is clear, the mods are
  supported, completion is `consistent_with_completed_play`, the client is
  native and the replay is a stable one. It holds the header's six counts, mods, total, play time, online
  score id and the two measured targets, then queues the owner's debounced
  skill recompute (`enqueuePlayerSkillsAfterSession`).
- **Which targets.** `countPressTarget` / `countLnTarget` from
  `measureReplayTiming`: the calibration's own replay targets, with every head
  osu! judged a miss scored as missed. The Etterna reading imports are rated at
  (`pressTarget`) credits those presses and sat about 0.2 pp above the estimate
  on the same replays; the count reading's bias is under 0.05 pp.
- **Pairing.** `compute_player_skills` reads the owner's rows
  (`readOfficialTimingClaims`, empty while the mode is off or the beta does not
  admit the account) and pairs a stable score with a row on the same beatmap,
  speed and window mods (DT/NC, HT, EZ, HR, V2) and all six counts, plus either
  the replay's online score id or the same total dated within 5 minutes. Either
  may arrive first. Invert, DA and lazer scores never pair.
- **The band.** The measured goals are clamped to the estimate plus or minus
  0.01 (press/hold) and 0.02 (LN axis), and a play the estimate leaves at the
  calc floor stays there. Measured 2026-09-25 on 5,796 cached stable replays:
  press p99 0.89 pp and LN p99 1.87 pp where the judge reproduced the header
  exactly (1.75 / 4.31 pp over every replay). An edited replay gains the band
  at most. The play is stored with `replayTimed: true`.
- **Where it shows.** The profile Recent tab's osu! rows that a claim pairs
  with carry `companellaTimed: { app }` (`tagCompanellaTimedScores`, the same
  match), and draw the measuring app's mark like an import's row. Rows that
  arrive live carry it from the next load.
- **What removes it.** An owner delete leaves the row, so deleting the imports
  that measured low changes nothing. A withdrawal (`discardLocalScore`) drops
  it; a review hold (`setReviewState`, the restricted-pp removal) sets it
  aside and the review route queues a recompute; the account wipe deletes it.
  `held` is the play's review state read at that moment, not a stored value, so
  excluding a play during processing also excludes its timing, and a restore
  brings it back.

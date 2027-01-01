# Companella: local imports

## Local imports

Plays osu!stable and osu!lazer had already saved on the player's computer,
found by Hashi, picked by the player and sent with their replays. They take
the ordinary reserve and upload steps under `capture_kind: "local_import"`; the
last file to arrive completes the submission (`auto_complete`), and
`POST complete` after that changes nothing. `/capabilities` describes the feature as
`local_import`, null while `COMPANELLA_LOCAL_IMPORT` is off, and an app shows
it only when it is there. Etterna plays are not taken.

- **Check.** `POST local-imports/check` (scope `companella:submissions:read`)
  takes up to 1,000 plays, each with `id`, `replay_sha256`, `chart_md5`,
  `played_at` and an optional `online_score_id`, and answers `new`, `tracked`
  (`source` `app` or `osu`), `deleted` or `rejected` (with the receipt's
  error), plus `chart_known`. It reads the player's own rows only, so it never
  says another account has a play. It is a hint; the receipt decides. A play
  whose replay hash, chart hash or date does not read is answered `rejected`
  with `invalid_play` on its own and the rest of the batch is still checked
  (until 2026-12-31 one such play failed the whole request with 400, which
  stopped a library's look at that page every time); an `online_score_id` that
  is not a string of digits is left out, since it is only a hint. Both are
  logged per request as `companella_local_import_check_unreadable` with a
  count per field, and a body refused outright as
  `companella_local_import_check_refused`. A play on
  a map that is not mania is `rejected` with `not_mania`, from the map's stored
  mode and convert mark (osu! gives a converted map's mode as mania); a file
  with no map row is left to the reservation.
- **Key.** The idempotency key is `local:<replay sha256>` and nothing else is
  taken. A receipt that ended without an answer about the play (`expired`,
  `processing_failed`, `installation_revoked`) opens again when reserved again;
  any other rejection and a deleted play stay closed. A play sent whole and
  still `queued` under an installation since disconnected would only be
  refused when its turn came, so the check answers `new` for it and reserving
  it again moves it, as it is, to the installation asking. Deleting a play writes
  its receipt back out with the replay's hash, so the check still knows it
  after the play's row is gone.
- **Chart.** Without the map's file the manifest may carry `chart: { md5 }`
  alone. The site fills in the rest from its own copy, or answers
  `422 chart_unavailable`, or `422 not_mania` when its copy is not a mania map
  (sending the file would be refused too). osu! is not asked.
- **Bundles.** `local-import-bundles.ts`, advertised as `local_import.bundle`.
  `POST local-imports/reserve` takes up to 250 manifests and answers each
  one's receipt or error in the order given; `PUT local-imports/files` takes
  the files it asked for in one body of up to 12 MiB: a 4-byte big-endian length, a JSON
  header of that length (`{ files: [{ submission_id, asset, byte_length,
  encoding? }] }`, `encoding: "gzip"` for a chart sent compressed) and the
  files in that order, charts first. There is no bundle record: each play is
  the ordinary submission row under its ordinary key, so a broken upload is
  repaired by reserving the same plays again, and the per-play routes can
  finish any of them. A chart several plays share is sent once. A play or file
  that is refused holds back only itself.
- **Status.** `POST local-imports/status` (same scope) takes up to 1,000
  `submission_ids` and answers each one's `state`, `review` and `error`, in the
  order asked. An unknown id, or another account's, reads `gone`.
- **Limits.** Reservations, open plays and daily bytes are counted apart from
  live plays (`local-import-limits.ts`; see `../companella-operations.md`). What
  an account keeps is still one total. An app can send a whole folder and close.
- **Upload cost.** Upload requests take turns (`UploadTurns`, four at once), so
  a rush of them waits in line instead of in front of page loads; none is
  refused for it. A reservation's chart lookup by md5 is shared and kept ten
  minutes, a player's stored and sent bytes are read at most every 30 s, and
  the open-play checks read a partial index of plays in flight, so an upload
  costs the same at a player's 20,000th play as at the first (about 3 to 4 ms
  of the serving thread, measured with 100 players at once).
- **Bundle cost.** About 0.3 ms of the serving thread a play against 1.8 ms
  through the per-play functions, before each request's own sign-in (measured
  with 20,000 plays behind the player). The body is read as it arrives and
  replays are stored about 2 MB at a time, one group while the next is read, so an
  upload never sits in memory whole and holds an upload turn only while it is
  storing. The bundle's own writes go to the serve-write thread.
- **Check cost.** A check takes up to 1,000 plays and costs a few statements
  whatever its size: the plays sit outside each join, so each is an index seek
  into the player's own rows. 2,000 plays take about 25 ms, so 8,000 saved
  plays are checked in a handful of calls a few seconds apart at most.
- **Processing.** `local-import-runner.ts`, not the job queue: a waiting play is
  its submission row in `queued`. Every other turn goes to the player with the
  fewest plays left and the rest go around every player, so a small import is
  done soon and a large one never stops. It takes one
  player's plays on the same chart together and never two of a chart at once,
  retries with the job's own waits, and puts back what a restart left half
  done. It runs on a thread with its own database connection
  (`local-import-thread.ts`), so the worker's other jobs and imports do not
  hold each other up. The next plays' replays are fetched while the current ones
  are worked on (`read-ahead.ts`). It has no
  pause between plays and `COMPANELLA_LOCAL_IMPORT_SLOTS` slots. While
  `HostPressure` is high (CPU pressure past `COMPANELLA_LOCAL_IMPORT_CPU_PRESSURE`,
  50, where the other background work stops at 40) it keeps one slot, which rests as long as it worked.
  Live plays keep the `companella` lane and never wait for it.
- **Giving way.** `import-hold.ts`. The runner begins no play while a live
  play has waited `COMPANELLA_LOCAL_IMPORT_LIVE_WAIT_SECONDS` (until none
  waits), while memory is short (`MemoryPressure`), or while a skill follow-up
  has waited `COMPANELLA_LOCAL_IMPORT_SKILLS_WAIT_SECONDS` (until that wait has
  halved). A live play is a submission job queued at priority 2 or more: an
  admin's replay import feeds the same job type at 1 and does not count. It
  begins at most `COMPANELLA_LOCAL_IMPORT_PER_HOUR` plays an hour, a minute's
  share at once at most; a retry or the next part of a long chart lookup is
  not counted again. Packing waits for live plays and memory too, not for
  skill updates. A player's time left is counted from where the runner went
  on, not across a stop. The rating a batch sets off is queued at
  priority 15, under anyone looking at a player; looking at the importer
  brings theirs forward. On a box where memory is always short, imports do
  not run: the log line names the reason.
- **Progress.** `import-progress.ts`, on the Imported plays tab of My Stats
  through `/api/my-data/import-progress` (bridge only: `GET` reads, `POST` takes
  `pause`, `resume` or `cancel`). The runner counts finished plays into
  `companella_import_progress`, one row a player while any of theirs wait, and
  reads who paused every second. The time left is at the player's own speed
  over the last minutes. Cancelling ends the waiting plays as rejected with
  `import_cancelled`, which can be reserved again, so the check reads them as
  `new`; plays already added stay, and plays still being uploaded are not
  touched.
- **Uploads.** The Imported plays tab lists imports by upload too, and removes
  one whole (`features/own-imports-list.ts`, `/api/my-data/import-uploads`). An
  upload is worked out, not stored: plays from one installation with no more
  than ten minutes between their arrivals (an hour for an admin's import). When
  a play arrived is on its receipt, and on the play once that is folded away.
- **Timing.** `companella_local_import_timing` in the log, every five minutes of
  a batch and at its end: plays, plays a minute, time worked and rested, the
  time in each stage (`stage-times.ts`), how many other plays were compared and
  how many of those had to be read from their replays.
- **Chart work.** A play on a file and speed that an import was already rated on
  by today's calc takes its chart facts from there (`readImportChartFacts`).
  Otherwise the chart is rated by the Rust addon (`native-analysis.ts`), but
  only while the native worker's lease covers the chart and skills jobs, since
  that is what says the addon matches the deployed TS. Live imports use both.
- **Age.** Any past date is fine. No date, or one ahead of the reservation, is
  `replay_date_invalid`, since the feeds would show it as just played.
- **After.** No `companella_score` event. The preview and the skill ratings are
  rebuilt by `companella_local_import_settle`, 20 seconds after the player's last
  waiting play and every ten minutes while more wait. Accepted plays count like any import.

### Whose play it is

Any name is taken: people play offline and on private servers under other
ones. `ownership.ts` decides whether a play is refused, or held (quarantined,
with a row in `companella_name_holds`) for an admin. The receipt says
`review: "held"`, and a rejection never says which check
gave it away, beyond the osu! score it matched (below).

| Check | Outcome |
|---|---|
| Replay named `osu!topus` or `osu!` | `automated_play_mods` |
| osu! gave the site the play for someone else: the same total within 5 minutes, with 10 or more judgements under MAX, or the same judgements, combo and total at any date with 10 or more 200s or worse | `replay_on_another_account` |
| Same press timing as another account's import (correlation 0.8 or more), where that one arrived live, or is under its holder's own name and this one is not | `replay_on_another_account` |
| The same, where either side could be the owner | held; the other copy too when only this replay names its sender |
| Press timing at 0.6 to 0.8 | flagged: counts until an admin rejects it |
| Presses dead on (spread under 3 ms) | held |
| Rated stable 4K presses like a program's (`machine-presses.ts`, below) | flagged, also when the app sent it as it ended |
| A rated stable play that ran under 0.80 of the speed it claims ("The key presses" in `submissions.md`) | held, also when the app sent it as it ended |
| Under another name: another site player's username (not `Guest`, osu!'s name for a signed-out player), over 1.3 times the player's level, or no level in that keymode | flagged: counts until an admin rejects it |
| Under a name an admin refused | held by name |
| Under their own name (or an earlier username osu! lists) | never held on level |

The press timing is how far off each of up to 512 notes was. It is read from
the other plays' replays the first time something is compared with them and
kept in `companella_timing_signatures` (up to 512 bytes a play, about 292 packed), with the new play's
own when there was any other to compare it with. A changed name,
date or score, or a shift of every press, leaves it as it was. Two plays are
compared with each note read against the median of the notes around it, so two
players who both run early through the same slow part of a map do not match.

Presses made by a program that adds random errors are not dead on. Three signs
together flag them: every finger holds its key alike, the notes of a chord are
off independently of each other, and so is each row from the one before. It
needs 300 presses a finger, 300 pairs of notes in chords, and a chart with at
most a fifth of its notes held, since on others the chart sets the hold times. This flag comes
before one for a name's level, so trusting the name does not clear it. Plays
imported before the check are not looked at again.

A refused play's match is kept in `companella_import_refusals`
(`import-refusals.ts`): which check decided, the other player, their osu! score
or import, and the correlation for press timing. It is listed under the held
imports for the admin. The player gets one part of it: `osu_score_id` in the
error, wherever the refusal is answered, when an osu! score was matched. A
match with another player's import is never mentioned.

Flagged and held plays are on `/admin/bridgers?tab=holds` (`import-holds.ts`),
one row per player, the most plays first. A flag is a `companella_name_holds`
row on a play still `clear`. The level rules flag rather than hold because they
catch a strong player's other keymode and joke names as often as someone
else's play; holding on them would leave the admin approving plays one by one.
A play under a name another player on the site has is held instead, and counts
only once the admin counts it or its name. The ones flagged that way before
were held once at startup (`name-hold-conversion.ts`).
An admin rejects or dismisses a flagged play, and counts or keeps hidden a held
one, for the whole player, one name or one play. A name's decision covers its
later plays too. Rejecting holds a flagged play; "Keep hidden" leaves a held
one held. Either takes the plays off the list (`dismissed_at`, or a refused
name); nobody has to decide for the rest to work. Searching a player by id or
whole username also lists the other names their imports count under with
nothing waiting on them (`listOtherNames`), since a name no rule flagged can
still be someone else's. Rejecting one there refuses the name and holds every
play counting under it (`wholeName`). Plays held by name before
flags existed were let through, flagged, once at startup
(`name-flag-conversion.ts`).

The player's level in a keymode is their osu! skill rating, or their fifth best
live or admin-imported play under their own name when that is higher; local
imports speak only for a keymode nothing else does. The settle pass looks at
level holds again once the batch is in.

Measured:

- 435,064 pairs of different players on one chart, from 49,355 plays
  (2026-12-23): 5 pass 0.6 and none 0.8. A copy with 8 ms of random jitter on
  every press stays above 0.6 in 99% of cases and above 0.8 in 90%. Before
  shared early or late stretches were left out, 43 pairs passed 0.6, up to 0.76.
- Presses that never drift (independent of each other) used to be flagged:
  25 of 20,696 imports (2026-12-23), ordinary plays of 88 to 100%, about what
  chance gives, so they are not looked for any more.
- The first big import (2026-12-23): 6 of 10,737 plays came to 0.60 to 0.71 of
  another player's timing, mostly on vibro and jack maps, two runs of one map
  near the same other play, so a match under 0.8 flags instead of holding.
  Plays already held were let through once, flagged
  (`press-flag-conversion.ts`).
- Generated-press test: 0.14% of those replays, and 87% of random noise. It
  needs 1,000 hits, since under that 1.3% of genuine replays read as generated.
  What it measured is in the hold's `detail_json`.
- Name and level rules over 10,443 stored imports under other names: 3.0% held
  (24 of 91 players, 30 decisions), half of them under another site player's
  username.
- Same result (2026-12-22): in 255,288 osu! passes, 99 pairs of different
  players had the same judgements, combo and total on one map. All 99 were full
  combos of MAX and 300s only, whose total follows from the number of 300s, so
  300s do not count towards the any-date rule. Plays refused before that were
  judged again once (`import-refusal-recheck.ts`). No pair passed the
  five-minute rule.
- Left out: plays by one account that overlap in time, which 161 players have.

Speed, on 200 real replays on a development PC (2026-12-20): CPU per play went
from 302 ms to 100 ms with the addon, and to 66 ms with 135 of the 200 reusing
chart facts. Two slots did 50,000 to 68,000 plays an hour, the same with 25,000
waiting. 900 ratings compared field by field between the TS, the addon and
reused facts had no difference. The VPS is slower and shared with the site.

On the server a batch of 4,391 plays ran at 80 to 180 a minute and dropped
under 10 whenever other jobs held the worker's event loop (2026-12-22). Of its
work, the largest part was reading other players' replays to compare with: up
to 11,208 for 1,756 charts. On a development PC, 390 of those plays with the
loop held 70% of the time went from 140 a minute to 539 on the thread, with
every result the same.

30 players at once (376 real plays on the same PC, 60 ms a storage read): 376 a
minute, 451 with replays fetched ahead, then 572 with three slots and 612 with
four, at the same CPU a play. Keeping whole replay bundles in memory instead was
left out: with 30 players in turn nearly every play would download its bundle
again. Choosing the next 100 plays takes 0.3 s with a million waiting.

Turns, simulated with ten players each of 4,400, 800 and 50 plays at 130 a minute:
going around everyone finished them after 6.7, 2.1 and 0.2 hours. With every
other turn to the smallest, half are done by 5.8, 1.1 and 0.1 hours and the last
by 6.7, 1.6 and 0.1.

A careful edit of one's own replay still passes, and so does a copy of a play
the site has never seen.

The Held imports tab on `/admin/bridgers` lists both kinds. A name is decided
once (`companella_name_rulings`): trusted takes its flags off and lets every
later play under it through unflagged, refused holds its plays and every later
one. A play held for its timing or date is let
through or removed on its own, whatever its name's ruling.

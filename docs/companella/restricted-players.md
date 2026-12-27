# Companella: restricted players

## Simulated pp for restricted players

osu! prices none of the plays of an account it turned away, so
`restricted-pp.ts` does, and the number stands in for the osu! one while the
account is gone: it ranks on the leaderboards like anyone's, with no marker.

- **Pricing.** During processing, an import whose chart is the exact file of a
  mania map (the md5 equals the checksum osu! gave us for the declared or
  matched beatmap id, or a cached official file with that md5), played under
  ranked mods only (NF, EZ, HD, HR, SD, PF, DT, NC, HT, FL, FI, MR; not
  ScoreV2, key mods, RD or CO), gets its star
  rating at the played rate (`dan/mania-star-rating.ts`, lazer's
  calculator) and its pp (`dan/mania-pp.ts`) stored in
  `companella_local_score_pp`, whatever the map's status. The pp is the lower
  of the header's judgements and the key presses' own, so a header nudged up
  inside the review threshold earns nothing for it.
- **What counts.** Only while the account is gone on osu!
  (`accountGoneOnOsu`), only plays received after the account last came back
  (`inactive_user_reviews.reactivated_at`, now written on every reactivation),
  on a map whose status is `ranked` or `approved` at read time, completed,
  with a clear review state, and only while the beta admits the account. The
  best play per beatmap, weighted 0.95 per place, plus
  (417 - 1/3) x (1 - 0.995^n) over the n distinct maps: osu!'s own aggregate
  (`UserTotalPerformanceAggregateHelper` in osu-queue-score-statistics). The
  list shows 200; accuracy is osu!'s weighted, normalised accuracy. The 4K
  and 7K totals (`variants`, shown under the profile pp as osu!'s are) run
  the same aggregate over those key counts' plays alone, without ranks. Each
  listed play carries its map's own 1.0x figures (`map`: stars, OD, HP,
  length, note counts) from the cached osu! beatmap, which the profile's
  Maniacard tab reads to draw the card; nothing is minted or snapshotted.
- **Archive.** When the account comes back (a clean sign-in or the admin
  toggle), every play before that moment stops counting at once and stays
  stored as an ordinary import; a later restriction starts from nothing.
  Detection lags until the player signs in, since nothing re-checks an
  inactive account.
- **Ranks.** The global rank is one below the lowest-pp active player osu!
  ranks at or above the total (plus any simulated player above); the country
  rank counts the country's ranked roster and simulated players above, and
  below the roster's top 100 it is read the same way as the global rank, from
  the country rank osu! gave the lowest-pp active player of that country at
  or above the total.
- **Where it shows.** Each play's own pp shows on its tracker and Recent row
  for every account (see "Privacy"); only the restricted total adds it up.
  Totals are computed on read (cached a minute) and merged
  into the global and region boards in the snapshot routes
  (`withExtraEntries`, only when the player would sit inside their country's
  roster), never into the cached board, the pack pool or `users`. Public,
  no-token routes: `GET /api/integrations/companella/public/players/<id>/pp`
  (totals, ranks and the list; the rate flag and review state stay out),
  `GET /api/integrations/companella/public/rankings?country=XX` (the site's
  country board merges these into osu!'s list), and
  `GET /api/integrations/companella/public/replays/<id>` (the .osr of any
  listed play on an official file, see "Privacy"), opened at `/replay?importId=`.
- **Control.** The Banned users tab of `/admin/players` shows each account's simulated pp and its
  plays, and removes flagged, chosen or all plays (the ordinary `quarantined`
  review hold, reversible) through
  `GET`/`POST /api/admin/companella/restricted-pp/<id>`. The same row blocks
  the account from Companella (`POST /api/admin/companella/block/<id>`,
  `account-blocks.ts`): its connections are revoked, and connecting,
  exchanging a code, refreshing and every credentialed request answer as for
  an account outside the beta until it is unblocked. A block removes no play;
  the cheated ones are removed as above. The Players tab on `/admin/bridgers` does the
  same for any account, restricted on osu! or not: it lists everyone with an
  import, a connection or a block (`GET /api/admin/companella/accounts`,
  `?filter=blocked`, `?q=` name or id), each account's plays
  (`GET /api/admin/companella/accounts/<id>/plays`), removes and restores
  single plays through the review route (Exclude / Restore), and blocks.
  Remove (`POST /api/admin/companella/remove`, `purgeLocalScore` in
  `scores.ts`) finishes an excluded play: its replay, analysis, timing, price
  and official-timing claim are deleted and `purged_at` is set, but the row
  stays excluded, so its fingerprint keeps refusing the same replay as
  `duplicate_play` and Restore can no longer clear it. It is refused while the
  play's submission is still processing. An owner delete still
  frees the fingerprint, as it always has.
- **Play count and time.** The standing's play count and play time (shown on
  the profile rail beside the simulated pp) count every checked import in the
  window, priced or not: each chart's length at the played rate. An account
  with no priced play still gets them, with pp 0 and no rank.
- **Skills and Activity.** For a gone account the profile's Skills and Activity
  endpoints answer from the checked imports in the same window. Its merged
  row (`skill-merge.ts`, see "Skill credit for regular players") has no osu!
  part: it folds the window's imports alone, and also holds the Activity tab's
  plays; the Skills, plays, Dan evidence, Unrated and Activity reads serve it,
  and its history pages like anyone's. A row from an earlier window is never
  served
  (`restricted-profile.ts`). Nothing reads osu! or queues osu! work: an
  import placed on the official beatmap it is (its exact file, or a clean rate
  copy on the family's lowest id, or a chart osu! does not have on its own
  negative id, see "Charts osu! does not have") goes through the official
  skill fold, plays lists and dan evidence (local charts are not listed among
  the unrated plays) with its own SSR and chart dan, and the
  calendar buckets imports by their feed display time.
  A beatmap with no official chart analysis takes its dan facts from the
  imports' own analysis (eligibility, OD, the verdict at each played rate), so
  its clears still count; it has no pattern tags. The cached read is dropped by
  every delete, quarantine and restore, as the standings are.
- **Leaderboards.** Such an account is on the boards like anyone else, from
  the same read (`readRestrictedBoardPlayers` and friends in
  `restricted-profile.ts`): the MSD and dan boards (`buildSkillBoard`) and the
  clears board take it when it is on a country roster, as they take every
  player, the clears board counting its imports only; the unrated board lists
  its imports' unrated plays in place of any rows stored before the
  restriction. The country board's 4K+7K order merges the simulated rows
  (with their `pp_4k`/`pp_7k`) as Global and regions do. Each board picks the
  change up on its next rebuild (at most five minutes).

Chart bytes live in the .osu artifacts database (`mania-hub-artifacts.db`)
beside the site's own `.osu` files, in `companella_chart_files` keyed by the
storage key and compressed with the same verified codec, while
`SLIM_OSU_ARTIFACTS` is on. The registry row in `companella_artifacts` is
unchanged and names where the bytes are (`location = 'db'`, null for the
object store), so references, quotas, collection and takedown work as before.
Charts stored earlier are copied over by `companella_chart_files_move`, which
flips each row and then deletes the object. The bytes are written before the
row flips, so a crash leaves an extra copy and never a row pointing at
nothing. Once settled they are packed (Packing in `architecture.md`). Replays
stay in the object store.

R2 bills per write, so a bundle's replays (local imports) go out up to 128 or
about 2 MB to an object (`storeReplayGroup`). Each keeps its own registry row and key, with
`pack_id` and `pack_offset` naming the object (`companella_replay_packs`) and
its place in it; a play sent on its own, live or not, still has its own object
and null there. Read a replay through `readReplay(db, storage, key)`, never
`readArtifact`, which finds nothing under a packed replay's key. A pack holds
one player's replays only and is never added to. Deleting a play makes its
replay unreadable at once, and the object goes with the last replay in it, so
an account wipe removes everything. An emptied pack whose delete failed is
retried by the staged-artifact sweep.

Chart files are different: they are the site's own map data, not a score. A
reservation first looks for the exact bytes in the pool, then in the site's own
`beatmap_osu_files` copy by declared md5 (re-hashed against the manifest before
it counts, `seedChartFromSiteCopy`), and only then asks the client for the
file. Contributed charts go into one shared pool: reuse is keyed by sha256, so
another account benefits only if it already holds the identical file. The
bytes are served through the owner-scoped score routes, and a local chart's
(one osu! does not have, with a stored analysis) through its public `/file`
route for the chart preview. The consent
screen says the file may be sent; there is no separate opt-in.

Deletion is owner-scoped and idempotent: access and eligibility go first, then
the preview is recomputed, then the objects are released. A retried job cannot
resurrect a deleted submission.

Whether an object is kept is read from what points at it, never from a counter
(`companella_artifacts.refcount` is legacy and no longer read). A replay stays
while its owner has a live score with that key, or a submission with the same
replay sha256 in `awaiting_assets`, `queued`, `validating`, `analyzing` or
`deferred`. A chart stays while any live score or such submission in the
environment uses its sha256, whoever uploaded it, so a shared chart survives
one owner's deletion. Deleting a score frees its replay at once if nothing else
needs it. `releaseArtifact` claims the row as `orphaned` in the same statement
that checks for references, deletes the object, then the row; a failed object
delete leaves the orphaned row for the next pass. The files of rejected,
expired and duplicate submissions, and charts nobody plays any more, are
collected by maintenance 24 hours after the later of their last write and the
end of their last reference. The end of a reference is read from the rows
themselves: a chart is held while any score on it was deleted, or any
submission on it changed (rejected, expired, deleted), within the grace; a
replay while any of its owner's submissions with that digest changed, except
an owner-deleted one. A collected chart keeps its `companella_local_charts`
row with `storage_state = 'collected'`; the
next reservation gets `needs_beatmap: true`, and re-uploading restores
`committed`. One window stays open: a removal that claimed a row just before an
identical re-upload of the same bytes took it back can delete the new object,
leaving a committed row with nothing behind it (object storage is not
transactional with SQLite). The completion check's HEAD catches this when the
delete lands before `POST …/complete`, and the client re-sends the file. If it
lands after, processing cannot read the file, retries, and ends
`processing_failed`.

`companella_local_charts` is keyed by sha256 alone. A row another environment
wrote (a production database copied to a dev box) holds the key, so uploading
that chart answers `409 chart_environment_conflict` and logs
`companella_chart_environment_conflict` instead of storing anything. Making
those charts uploadable would need the table rebuilt with `(environment,
sha256)` as the key.

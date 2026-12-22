# Companella: admin entries and other servers

## Admin replay imports

When a player sends their replay files directly, an admin drops the folder on
the Import replays tab of `/admin/bridgers`. The browser posts the `.osr` files
in batches to `POST /api/admin/companella/replay-imports/<userId>` (admin
token), and `GET /api/admin/companella/replay-imports?user=` looks the account
up by id or username with where its imports stand.

- **Installation.** Each account gets one installation under the client id
  `replay-import`, created on first use. It is not a registered client: it
  holds no key or credential, nothing can authorize under it, and
  `listInstallations` leaves it off the player's own connection list.
  `usage.ts` counts only Companella's client id, so these plays never reach
  `/companella/usage`. Rows carry no app mark.
- **Staging.** Each file's header names its chart by md5, looked for in the
  import pool and the site's own `.osu` cache (no osu! call while staging).
  When found, it becomes a
  normal submission (`manual_import`, a kind the manifest parser takes from no
  client; idempotency key from the replay's
  sha256, so the same file dropped again answers "already imported") with its
  replay stored, left in `awaiting_assets` for 30 days. The incomplete cap and
  the byte budgets do not apply to this path. An unfinished submission keeps
  its replay referenced, so the artifact sweeps leave it alone.
- **Map lookup.** A play whose chart the site has no file for waits in
  `companella_replay_import_lookups` (the replay base64 in the row, cleared
  once the row settles) and answers "looking up map".
  `companella_replay_import_map_lookup` rides the `osu-file-cache` lane below
  the file prefetches, pauses with the other osu! API jobs, and settles 5
  replays per link: it asks osu! for the map by md5 (`/beatmaps/lookup`), stores
  a native mania map's row and `.osu` file as manual entries do, and stages the
  play for the feeder. A convert settles as `converted_map` without a download,
  an md5 osu! does not know (a rate edit, a BMS convert, an older revision of an
  updated map) as `map_not_on_osu`, and 5 failed attempts as `lookup_failed`;
  a 429 ends the link and the next waits a minute. The account's progress lists
  the settled ones by file name. The same file dropped again answers from its
  row and asks osu! again only after 7 days. Looking an account up restarts a
  chain that stopped, e.g. while osu! API jobs were off.
- **Feeding.** `companella_replay_import_feed` rides the `companella` lane and
  completes up to 16 plays per account at a time, enqueued at priority 1 so a
  player's live imports (priority 2) go first. It runs every 10 seconds while
  anything is waiting or in flight. Processing is the ordinary pipeline, except
  that the owner's preview is not rebuilt after each play. The feeder rebuilds
  it and queues a skills recompute once an account's batch drains.

## Admin manual entries

Plays that cannot be imported at all (old or offline plays that only survive
as a video) are entered by hand on the Add plays tab of `/admin/players`:
beatmap, date and accuracy, and optionally mods (none is NoMod), the six
judgement counts, combo, score and a video link. `POST
/api/admin/companella/manual-scores/<userId>` (admin token) stages one, `GET
/api/admin/companella/manual-scores?user=` lists an account's entries, and
`POST .../<userId>/delete` deletes one.

- **Staging.** The map's row and `.osu` file are stored from osu! when the site
  lacks them, the file goes into the import pool, and the entry becomes a
  `queued` submission (capture kind `manual_entry`, which the manifest parser
  refuses from clients) under the account's `manual-entry` installation, made
  like the replay import one and left off the player's connection list.
- **Processing.** `processSubmission` hands it to `runManualPipeline`: the
  score is the entry itself, completed and clear, with provenance
  `admin_entered`, no replay and the fingerprint `manual:<submission id>`. It
  is rated as an official play without a replay is (`calibrateScoreForMsd` on
  its judgement counts, else its accuracy; Prism's ScoreV2 goal on 6K-8K),
  priced only when it has counts, and the preview and skills recompute after.
- **Listing.** It then shows wherever a listed import does. `companella.replay`
  stays false, so nothing offers Watch, and the row's mark is a link to the
  video (`companella.video`), or no mark without one. The map Scores board
  ranks an entry without counts on its accuracy.

## Mamestagram plays

"Add a missing score" also takes plays from Mamestagram, a private osu! server
that runs bancho.py, with its public, keyless API (`https://api.mamesosu.net`,
`MAMESTAGRAM_API_ORIGIN`, empty turns it off). The code is `bancho-py.ts`,
shared with ppy.sb. A play becomes a manual entry
under the account's `mamestagram` installation, so everything in "Admin manual
entries" applies, with provenance `mamestagram`; rows carry the server's logo
(`companella.app` is `mamestagram`) and the details line reads "via
Mamestagram".

- **Account link.** A Mamestagram account carries no osu! id. The account is
  the one the owner's Mamestagram profile link names (`user_server_links`,
  `/profile/<id>/mania`), and the dialog shows anything Mamestagram only while
  that profile link exists. The backend hands out a code
  (`companella_mames_links`), the owner puts it on their Mamestagram userpage,
  and `get_player_info` must return it in `userpage_content`. One Mamestagram
  account links to one osu! account. Unlinking keeps the plays already added.
  The link routes (`/api/mamestagram/link/<userId>`) answer the bridge token
  only, with the viewer the site verified.
- **Picking a play.** Plays on Mamestagram's site have no page or link of
  their own, so the dialog lists a linked account's plays
  (`GET /api/mamestagram/plays?userId=&list=best|recent|map&beatmapId=`):
  its best 100, loved maps included (`get_player_scores`), its latest (the last pages of
  `/v2/scores`, which sorts oldest first, named through the site's files and
  `get_player_most_played`), or its plays on the chart of a pasted osu! or
  Mamestagram beatmap link (`/v2/scores?map_md5=`). Fails are left out.
  Anyone can list and add a linked account's plays, as with osu! links. A
  `render.mamesosu.net/embed/<id>` link (the replay popup, the one URL that
  names a play) is taken as a link too.
- **Adding.** `POST /api/mamestagram/scores` with `scoreId` or `link`, on the
  score-submission rate buckets. Other modes, automated or contradictory mods,
  a chart osu! does not have and a chart whose current osu! file differs from
  the one played are refused. The idempotency key `mamestagram:<score id>`
  makes a repeat answer "already tracked".
- **Requests.** Lists and the plays in them are cached in memory for 10
  minutes, so adding a listed play costs nothing, except a play only read
  from `/v2/scores`, which lacks the geki count and is read again with
  `get_score_info`. One client per process, one request at a time, at least a
  second apart and at most `MAMESTAGRAM_REQUESTS_PER_MINUTE` (default 20), with
  a User-Agent naming the site. A 429 pauses every request for its
  `Retry-After` (10 minutes without one), a Cloudflare challenge for 30
  minutes. Nothing is crawled or synced.

## ppy.sb plays

ppy.sb runs bancho.py too (`https://api.ppy.sb`, `PPYSB_API_ORIGIN`, empty
turns it off), so its plays go through the same code as Mamestagram's
(`bancho-py.ts`) and everything above holds, with provenance `ppysb`, the
idempotency key `ppysb:<score id>`, the link table `companella_ppysb_links`,
routes under `/api/ppysb/` and failure codes that start with `ppysb_`. What
differs:

- **Account link.** The profile link is `osu.ppy.sb/user/@<handle>`,
  `/user/<id>` or `/users/<id>`; the handle goes to `get_player_info` without
  its `@`, which the API turns down. The code is looked for in
  `userpage_content`, then, since osu.ppy.sb keeps userpages in a table the
  API never reads (it answers null), in the site's `user.userpage` tRPC query
  (`osu.ppy.sb/api/trpc/user.userpage`, one more request; its devalue answer
  is searched as text from `profile:` on, never evaluated).
- **Score links.** Plays have pages, so a pasted `osu.ppy.sb/score/<id>` link
  is one `get_score_info` request, and an added play links back to its page.
- **Stable only.** There is no lazer API, so no play is read as a lazer one
  and nothing is asked beyond the v1 and v2 endpoints.
- **Lists.** The latest plays are one request (`get_player_scores` with
  `scope=recent&include_failed=false`, newest first). `/v2/scores` carries the
  geki count, so a play listed on a chart is added without a second read.
- **Requests.** Its own limiter instance, at most
  `PPYSB_REQUESTS_PER_MINUTE` (default 20).

## Torii plays

"Add a missing score" also takes plays from Torii, a private osu! server whose
site answers an osu!-shaped API under `/api/v2` (`https://toriinova.com`,
`TORII_WEB_ORIGIN`, empty turns it off; requests carry `x-api-version` for
lazer's score shape). Links on the old `shikkesora.com` domain still parse. A play becomes a manual entry under
the account's `torii` installation with provenance `torii`, the same way as a
Mamestagram play; rows carry Torii's logo and the details line reads "via
Torii".

- **Account link.** The account is the one the owner's Torii profile link
  names (`user_server_links`, `/users/<id or name>`). The backend hands out a
  code (`companella_torii_links`), the owner puts it on their Torii userpage,
  and the API's user (`/api/v2/users/<account>/mania`) must show it in
  `page.raw` or `page.html`. One Torii
  account links to one osu! account. Unlinking keeps the plays already
  added. Link routes: `/api/torii/link/<userId>`, bridge token only.
- **Adding.** The API shows no play by its id without a login, so a pasted
  `/scores/<id>` link is looked for among the paster's linked account's best
  and latest plays (two requests at most, cached), which carry osu!'s beatmap
  id, lazer's judgement counts (`perfect`, `great`, `good`, `ok`, `meh`,
  `miss`) and mods with their settings. A play on another account is not
  found. The lists leave out the chart's md5, so it is read from
  `/api/v2/beatmaps/<id>` (one request per chart, cached). `POST /api/torii/scores` with `scoreId` or
  `link`, on the score-submission rate buckets. Fails, other modes, converts,
  automated or contradictory mods and a chart whose current osu! file differs
  from the one played are refused. A play with a `legacy_score_id` was set
  on stable and is stored as a stable play without lazer's Classic mod. The
  idempotency key is `torii:<score id>`. Torii's pp is not shown.
- **Picking a play.** `GET /api/torii/plays?userId=&list=best|recent` lists
  a linked account's best 100 or latest 100 passes
  (`/api/v2/users/<id>/scores/best|recent`; key counts from the site's own
  beatmap rows), cached for 10 minutes with the plays in
  them.
- **Requests.** The same limiter as Mamestagram's, its own instance: one at
  a time, at least a second apart, at most `TORII_REQUESTS_PER_MINUTE`
  (default 20), pausing on a 429 or a Cloudflare challenge. Nothing is
  crawled or synced.

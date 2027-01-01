# Companella: architecture

## What it is not

- Not anti-cheat. A complete replay is an editable file, and input simulation is
  indistinguishable from play. Nothing here proves a human set a score.
- Not identity verification. An installation credential proves possession of a
  signing key, and nothing about the machine or the person holding it.
- Not an osu! result. Imported plays are marked `client_submitted` for life.
- Not a generic OAuth provider. Two fixed client ids, no dynamic registration,
  no secret issued to anyone.

## Shape

```
Companella / reference client
    |  HTTPS, DPoP token + a fresh proof per request
    v
frontend  /api/integrations/companella/v1/*        (src/routes/api/integrations/…)
    |  narrow proxy: bridge token + the client's credentials in their own headers
    v
backend   /api/integrations/companella/native/*    (http/routes/companella.ts)
          /api/integrations/companella/v1/*        (same handlers, called directly on the API host)
    +-- SQLite: installations, grants, credentials, submissions, scores, previews
    +-- private R2 prefix: replays (and charts stored before the move below)
    +-- .osu artifacts database: chart bytes (chart-bytes.ts)
    +-- the ordinary job queue: one submission per job, two at once
    |
    v
frontend  /companella  (owner-scoped server functions -> …/manage/*)
```

The native API is also served on the API host itself, at the public `v1`
paths, so a client calling it there does not depend on the frontend being up.
`COMPANELLA_API_ORIGIN` (falling back to `LIVE_PUBLIC_ORIGIN`) names that
host; `/capabilities` reports it as `api_base_url`, null while it is unset. The
handlers are the same ones `native/*` runs: the credentials come from the
standard `Authorization` and `DPoP` headers instead of the proxy's, the proof's
`htu` must name the API host instead of the site (a proof signed for one host
is refused on the other), and the country is the edge's own `CF-IPCountry`
under `TRUST_PROXY_HEADERS`. Nothing the proxy builds is read from outside:
`x-companella-*` headers on a direct request are ignored, and `manage/*` stays
behind the bridge. It is routed ahead of the per-IP page budget on its own
per-IP bucket (`COMPANELLA_NATIVE_RATE_PER_MINUTE`, default 600), with the
per-account windows as the real throttle, and keeps the proxy's error
discipline: an unexpected failure answers the envelope's `internal_error` (or
OAuth's `server_error`), never the exception's text.

The two backend surfaces are disjoint. `native/*` needs the bridge token AND a
valid DPoP access token with a fresh proof; `manage/*` needs the bridge token
AND an actor the site derived from its own session cookie. A generic route that
accepted either is how a write-as-any-user path gets built, so there isn't one.
The one admin action, the review decision on a held play, is a third route
again: `POST /api/admin/companella/review` answers to the admin token alone and
reads no actor (see `../companella-operations.md`). Nothing on `manage/*` treats
the admin token as a way past the allowlist.

The actor's name travels percent-encoded in `x-companella-actor-name`, cut to
60 code points before encoding. The backend decodes it once; a value that does
not decode, or carries control characters, is `400 invalid_actor`. Usernames
are stored decoded. Rows written before 2026-09-22 may still hold the encoded
form (`Some%20Player`); approving the same key again rewrites the
installation's name.

## Modules

Backend, all under `backend/src/integrations/companella/`:

| Module | Responsibility |
|---|---|
| `config.ts` | The whole configuration block, read once at boot. Fails closed. |
| `schema.ts` | Additive DDL, called from `db.ts`'s migration pass. |
| `protocol.ts` | Wire types, manifest validation, error envelope. |
| `proof.ts` | RFC 9449 proof checking and RFC 7638 thumbprints, on Node WebCrypto. |
| `credentials.ts` | Opaque hashed credentials; the durable proof-replay store. |
| `authorization.ts` | Redirect rules, consent, one-time codes, PKCE, token issue. |
| `installations.ts` | The rows behind the page, plus rename / revoke. |
| `storage.ts` | R2 (production) and a local-disk adapter (never in production). |
| `chart-bytes.ts` | Chart bytes in the .osu artifacts database (`companella_chart_files`), the object store as fallback, and the job that moves older charts over. |
| `chart-packs.ts` | Settled chart files packed by mapset, or read from the site's own copy of the same file. |
| `replay-codec.ts`, `replay-packing.ts` | Settled plays' replays in about 41% of their size, and back to the exact file. |
| `packing.ts` | The loop on the import thread that folds and packs between imports (`COMPANELLA_PACKING`). |
| `artifacts.ts` | Staged/committed object registry. An object stays while something points at it; the rest is collected. |
| `charts.ts` | Exact chart bytes, parsed facts, shared-pool consent. |
| `chart-matching.ts` | Read-only relationship lookup and the directional rate. |
| `lzma.ts`, `replay-file.ts` | Bounded LZMA1 and `.osr` parsing. |
| `validation.ts` | Identity, completion and the mod capability matrix. |
| `played-chart.ts` | The chart a play was made on: the upload, or what Invert or Hold Off makes of it. |
| `replay-timing.ts` | Judges the replay's key presses: the Wife3 goals the rating runs at, and the header check. |
| `admin-accounts.ts` | The admin list behind the Players tab on `/admin/bridgers`: every account that has used Companella, and one account's plays. |
| `usage.ts` | Aggregate usage of the Companella app alone (its own client id, never Hashi or the test client) behind `GET /api/admin/companella/usage`, for `/companella/usage`. Names no player. |
| `account-blocks.ts` | The admin block: an account caught cheating stops connecting and sending plays, and its connections are revoked. |
| `skill-overlay.ts` | Public skill ratings (MSD, patterns, Dan) for active osu! accounts: checked imports combined with retained official evidence at read time. |
| `skill-merge-store.ts` | How the saved merge is stored: the imports' overlay over the official pool, rebuilt on read. |
| `skill-merge-chunks.ts` | Where a saved merge keeps its import plays with `COMPANELLA_MERGE_CHUNKS` on: chunk rows of heads and bodies, read a keymode or a page at a time. |
| `skill-merge-results.ts` | Answers the merge job saves beside the row: each keymode's Dan evidence lists, a large keymode's plays list cohorts, the My data tiles, and the parts of a chunked row no page read wants. |
| `play-tables.ts` | The one table imported plays are stored in, the views it is read through, and the conversion of the five tables before it (see "How a play is stored"). |
| `plays.ts` | Every write to that table, and folding a settled play's receipt and replay row into it and back out. |
| `rating-cell.ts` | The compact form of a play's MSD, SSR, LN skill and chart dan. |
| `slim-storage.ts` | The maintenance pass's rewrites of older rows into their smaller form (settled plays, merges, accepted submissions, ratings, previews). |
| `local-charts.ts`, `local-chart-id.ts` | Imports on charts osu! does not have: the eligibility rule, the 1.0x chart analysis job, per-player families, and the map card behind `GET /api/companella/local-charts/<id>`. |
| `map-board.ts` | The imports on one map's own file for its Scores board, and the map a chart md5 is the current file of. |
| `poll-hold.ts` | Holds a player's recent-score polls while Hashi's presence is live, and polls once when it ends. |
| `official-timing.ts` | Stores an import's timing for the official play osu! delivers for the same run, and pairs and clamps it for the skill compute. |
| `osu-twins.ts`, `osu-twins-backfill.ts` | Which imports are a run osu! also delivered, kept on the play, and the one-time pass that paired the plays stored before that (see "Runs sent both ways"). |
| `local-import.ts`, `local-import-limits.ts` | Local imports: plays the game had already saved on the player's computer, sent from the app. The check before sending, a chart named by md5 alone, the batch's rating pass, and their own limits (see "Local imports"). |
| `local-import-runner.ts` | Works through waiting local imports: every other turn to the smallest, the rest around every player. |
| `local-import-thread.ts` | The thread it runs on, with its own database connection. |
| `import-hold.ts` | When the runner gives way: live plays waiting, memory short, skill follow-ups waiting, and the ceiling on plays an hour. |
| `imports-aggregate.ts` | The imports' part of a merge's inputs, in a module a read thread can run without loading the merge. |
| `live-plays.ts` | Live plays off the job queue: what an accepted one sets off, one player's plays in order, and the switch and slot count of their thread. |
| `live-play-thread.ts` | The thread live plays run on when switched on, with its own database connection; the worker publishes what it accepts. |
| `skill-merge-thread.ts` | The thread the merge jobs run on, one at a time, with its own database connection. The steps are in `skill-merge-step.ts`. |
| `import-progress.ts` | How far a player's import is, and pausing or cancelling it. |
| `read-ahead.ts`, `replay-ranges.ts` | Fetch the next plays' replays before their turn, a player's next 100 together, with one request for neighbours in one object. Packing reads its groups the same way. |
| `import-refusals.ts` | Whose play a refused import was matched with, for the admin. |
| `native-analysis.ts` | An import's chart work through the Rust addon, and when its numbers may be used. |
| `ownership.ts` | Whether a local import is another player's, looks made up, or is past what the player has shown, and the admin's decisions on names. |
| `timing-match.ts` | The press-timing signature two plays are compared by, and the test for generated presses. |
| `timing-signature-cell.ts` | That signature packed. |
| `machine-presses.ts` | Whether a 4K play's presses read as a program's with random errors added. |
| `lazer-history.ts` | What older osu!lazer releases did differently at a changed speed: hit windows and the replay clock. |
| `stored-rate-checks.ts` | Gives plays already imported what a new one gets from the speed check, once. |
| `replay-import.ts` | Admin replay imports: a player's `.osr` files dropped on `/admin/bridgers?tab=import`, staged as ordinary submissions and fed to the lane a few at a time (see "Admin replay imports"). |
| `manual-scores.ts` | Plays an admin enters by hand on `/admin/players?tab=add`, with no replay: staged as submissions the ordinary job rates (see "Admin manual entries"). |
| `bancho-py.ts` | Plays from a private server that runs bancho.py, in "Add a missing score": the account link, the rate-limited API client, the cached play lists, and staging a play as a manual entry. One `BanchoPyServer` per server, told apart by a spec. |
| `mamestagram.ts` | Mamestagram as a `BanchoPyServer`, under its own names (see "Mamestagram plays"). |
| `ppysb.ts` | ppy.sb as a `BanchoPyServer` (see "ppy.sb plays"). |
| `torii.ts` | Torii plays in "Add a missing score", the same way (see "Torii plays"). |
| `private-server-client.ts` | The rate limiter both servers' clients share. |
| `analysis.ts` | Per-play MSD / SSR / LN / chart-dan through the existing engines. |
| `preview.ts` | The experimental aggregate, and its deduplication. |
| `process.ts` | The job body: validate, store, match, analyze, recompute. |
| `security-events.ts` | What the server observed. Not a cheating score. |
| `lifecycle.ts` | One self-chaining maintenance job: retention, recovery, object collection. |
| `public-profile.ts` | The imports of an account osu! turned away, for its public profile. |
| `public-feed.ts` | Every account's checked imports as tracker and profile Recent rows, merged at read time. |
| `presence.ts` | Live presence: what a connected player is doing in osu! right now, in memory only. |

The replay judge itself is shared with the replay viewer: one copy under
`backend/src/replay-judge/`, reached from the frontend as `#replay-judge/*`
(see the root `AGENTS.md`).

Frontend: `src/lib/companella-integration/` (proxy, server functions, browser
test client), `src/components/companella/`, `src/routes/companella*.tsx`,
`src/routes/api/integrations/companella/v1/*`, `src/routes/api/companella/*`.
`/companella/docs` (`src/routes/companella_.docs.tsx`) is the public page sent
to client authors, with the spec and the reference client served beside it.
`/companella/usage` (`src/routes/companella_.usage.tsx`) shows that usage to the
site admins and Companella's developer, whose osu! id is listed in
`src/lib/companella-usage.ts`; the server function re-checks the signed-in id on
any host and everyone else gets a 404.

## Connecting an installation

Authorization code + PKCE S256 + DPoP key binding, with an external browser and
a loopback redirect (RFC 8252).

1. The client creates a P-256 key, binds a loopback listener on an ephemeral
   port, and opens `/companella/authorize` with `client_id`, `redirect_uri`,
   `state`, `code_challenge`, `code_challenge_method=S256`, `scope` and
   `dpop_jkt`, plus an optional `app_name`. The consent screen names the app
   from `app_name` as sent (stored on the request, printable, 40 characters at
   most) and says "An external application" without one; nothing is looked up
   from the client id.
2. An unauthenticated browser goes through the ordinary osu! login first, with
   a `next` that points back at the same URL and keeps the OAuth query
   (normalized to a path on this site). Only then does the page validate the
   parameters and open a short-lived request row: `manage/authorize/request`
   needs a signed-in actor (`401 no_actor`), current beta membership (`403
   account_not_allowed`) and at most 10 requests per account per minute (`429
   rate_limited`, `Retry-After: 60`). A failure to open the request is shown
   as what it is (signed out, not in the beta, bad parameters) rather than as
   an expired request.
3. The consent screen names the osu! account and the client, takes an
   installation name, and takes the two consents separately: importing scores,
   and contributing chart files to the shared pool.
4. Approval is a same-origin POST carrying the consent token minted with the
   request. A GET, a page load, or an existing session can never approve.
5. The backend records consent and issues a one-time code bound to the account,
   request, client, redirect, scopes, PKCE challenge, environment and key
   thumbprint.
6. The browser redirects to the loopback callback with `code` and `state`. No
   token is ever in a URL.
7. The client exchanges the code with its verifier and a fresh proof. The code
   is consumed by a conditional UPDATE, so a duplicate exchange is a losing race
   rather than a second installation. An account taken off the allowlist
   between approval and exchange gets `invalid_grant` with an
   `error_description`.

Reconnecting an already-approved key reuses its row (partial unique index on
`environment, user_id, key_thumbprint` where active), so a reinstall does not
leave a graveyard, and refreshes the stored username. Two different keys on one
account are two installations, like a second PC.

Lifetimes: consent request 10 minutes, code 2 minutes, access token 5 minutes,
refresh 30 days idle with no absolute cap, so a client that refreshes at least
once a month stays connected. Refresh credentials are
sender-constrained and **not** rotated: RFC 9700 allows either, and doing both
means a lost response burns a credential the client never received. The refresh
grant mints a new access token only and echoes the refresh credential the
client sent. An account that has left the beta gets `400 invalid_grant` ("This
account is not in the beta.") from refresh; its refresh credential stays valid,
so re-admitting it needs no new approval.

The token endpoint writes nothing for a proof over a made-up grant: the proof's
`jti` is recorded only once the code or refresh credential in the body is found
and bound to the proof's key, and (for a code) after the key and PKCE checks
but before the code is spent. A replayed proof over a real grant is
`invalid_dpop_proof` and does not spend the code.

Nonces at the OAuth endpoints: `/oauth/token` and `/oauth/revoke` answer a
missing (when required), expired or foreign nonce, or an out-of-window `iat`
(a client clock that is off), with `400 use_dpop_nonce`,
`WWW-Authenticate: DPoP error="use_dpop_nonce"` and a fresh `DPoP-Nonce`
(RFC 9449 section 8), even while `COMPANELLA_REQUIRE_PROOF_NONCE` is off. A
server with no nonce secret answers `invalid_dpop_proof` instead, since asking
for a nonce it cannot issue would loop the client. Revocation needs a proof
signed by the key the token is bound to, on the same nonce terms. A valid
nonce replaces the `iat` window as the freshness bound, so used proof ids are
kept for the longer of that window and the nonce lifetime.

## Runs sent both ways

A run the app sent and osu! also delivered is one play. Which imports those
are is decided once and kept on the import: `companella_plays.osu_twin` holds
the osu! score id of the play it stands behind (0 when osu!'s row has none),
null on a play only the app sent (`osu-twins.ts`). The feeds, the Tracked tab
and My Stats counts, the profile's Recent and Activity tabs, and a removal of
osu!'s copy all read that column; none of them looks the osu! row up. The
views do not carry it (another build recreating them would drop it), so a read
through a view takes it off the play's row by id.

The rule is the one the Activity tab always paired by, against the player's
activity refs, which are never pruned: the osu! play the replay names; else,
for an import on an official map's own file, the nearest passed osu! play of
that map dated within 5 minutes, one to one, so two quick runs of a short map
stay two plays. Totals are not compared. Only a play listable by its own row
pairs.

A lazer replay names its play by the id osu!'s row is filed under, so a lazer
import pairs by that id only and never by map and time. Pairing it by time put
a run the app missed onto the import of the run before it, and every pair
after that one off (five runs of one map in five minutes, four imports, rows
filed 40 minutes late and newest first). A stable replay names the legacy id,
which osu!'s row often does not carry, so it still pairs by map and time.

- `pairNewImport` runs when a play is stored and again when it is priced
  (which names its official map), against the unpacked refs.
- `pairNewOsuPlay` runs when ingest files a passed play, against the player's
  listed imports shown within the window (one probe of the listed index for a
  player with none).
- `repairOsuTwins` works one player's whole history out again: the play each
  replay names first, then every pair that still stands. It runs with each
  merge job (after an accepted
  import, a moderation, a skills compute), which covers a replay the player
  already had, a play let through review and osu! plays filed late.
- Removing an osu! play clears the pairing (`clearOsuTwin`); removing a
  player's whole activity clears all of theirs.
- `ensureOsuTwinsBackfilled` paired every stored play once at boot
  (`companella_osu_twins_backfill:v1`; 689 players and 57,969 pairs in 23 s on
  a copy of production). Until it finishes after the deploy that adds it, a
  run sent both ways is listed twice.

Before this the feeds matched an import against `score_events` on every read,
which is pruned after two weeks, so of 110,895 listed imports they found 5,507
twins where the activity refs hold 57,968, and the Tracked tab listed the rest
twice. The map Scores boards and the skill merge keep their own handling of a
run sent both ways (one row per player; one play per slot).

## How a play is stored

A play is one row of `companella_plays` (`play-tables.ts`). A new osu! play takes
about 600 bytes with its indexes once settled; the five tables before it, with
the receipt and the replay's registry row, took about 4,080.

- **Reading.** `companella_local_scores`, `companella_local_score_analysis`,
  `companella_local_score_timing`, `companella_local_score_pp` and
  `companella_official_timing` are views over it, with the columns the tables
  of those names had. Use them for reads. A query that ranges or orders by date
  over many players, or looks up a chart, an installation or a replay, names the
  stored column instead (`received_ms`, `played_ms`, `chart`, `installation`,
  `has_replay`), because the view's text form has no index.
- **Writing.** Always `companella_plays`, through `plays.ts`. A view takes no
  write.
- **A player's listed plays.** `idx_companella_plays_listed` holds each play
  that is listable by its own row (`playIsListable`: not deleted, not held, a
  completed run, sent by the app itself) under its owner and the time a feed
  shows it (`playDisplayMs`), with `osu_twin`, `folded` and `environment`. A
  pass over all of one player's plays (My Stats) is answered from it alone, 1.5 ms
  for 8,500 plays against 110 ms through the view; only a play whose receipt is
  not folded yet needs its row. The index is about 24 bytes a play.
  A feed read of one player's plays also picks its newest from it before
  joining anything (`newestOfOnePlayer`, `public-feed.ts`).
- **Nulls.** A null column holds the usual value (`PLAY_DEFAULTS`) or one the row
  gives: accuracies from the counts, the rating OD, the cache key. The view
  fills it in. A play entered without counts stores the accuracy it was given.
- **Small forms.** Dates are milliseconds, and the dates of the analysis, timing,
  price and match are offsets from the arrival. Hashes are bytes, with 8 of the
  32 kept of the replay fingerprint. Charts and installations are their `seq`,
  given by a trigger. Names, cache key forms and client versions are rows of
  `companella_play_terms`. The replay's storage key is worked out from the owner
  and the hash (`replayKeyOf`). The ratings are one cell (codec `0x23`), whose
  lists of shapes and words only ever grow at the end.
- **Settled plays.** An hour after it arrives, an accepted play takes in its
  `companella_submissions` and `companella_artifacts` rows (`foldSettledPlays`),
  and those are deleted. Receipts, the replay reads, the storage quota and the
  check for local imports answer from the play. `folded` is 1 for these, 0 for a
  play that keeps its rows (a manual entry, or one whose receipt disagrees with
  it), null before it was looked at. Deleting, withdrawing or purging a play
  writes both rows back first (`unfoldPlay`). A folded receipt no longer has its
  request's idempotency key and hash; its last-updated date is that of the
  analysis and its expiry date that of the arrival. Sending the same replay again still finds the play, by
  the replay's hash.
- **Play ids.** A play's id is its submission's id, or a random one where that is
  taken.
- **Conversion.** The first boot converts the old tables in one transaction,
  renames them `*_old`, reads every value back through the views and records the
  columns that differ in `live_meta` `companella_plays_conversion` (`different`,
  empty when all match). It held the boot about 9 s for 147,000 plays. The
  maintenance pass removes the `*_old` rows three days later, and never while
  `different` lists anything. Settled plays are not folded before that. See `docs/companella-operations.md` for going back.

## Packing

`packing.ts` runs on the import thread while no import waits, workers are not
paused and the box is not short of CPU or disk. It always folds settled plays
(the maintenance pass does too, in 1.5 s every 15 minutes). A backlog is worked
off slowly: a step that wrote to the database is followed by a rest nine times
its length (0.5 to 30 s), a group of replays by one as long as itself (1 to
60 s), and nothing starts while the database's write log is over 256 MB. The
rest is behind `COMPANELLA_PACKING`, in this order, except that charts and
replays take turns:

- **Press timing**: `companella_timing_signatures.version` 2, about 292 bytes
  instead of 504. Offsets are rounded to 3 ms, misses are exact. A comparison
  that comes out at 0.5 or more is made again with the exact offsets from the
  play's replay, so nothing is refused, held or flagged on rounded ones unless
  that replay is gone.
- **Local chart analyses**: `classification_json` and `msd_json` as the codec
  cells official charts use.
- **Chart files**: an hour after it arrived, a chart leaves
  `companella_chart_files`. When the site stores the same file as an official
  difficulty's (about two thirds), `companella_chart_places` names that entry
  of `osu_file_packs`, and the pack keeps the entry for as long as it is named,
  also after osu! has a newer version. Otherwise it goes into its mapset's pack
  in `companella_chart_packs`. The place is written in the transaction that
  removes the chart's own row.
- **Replays**: a player's folded replays, up to 256 or 8 MB read at a time,
  once 64 wait or the oldest is a week old. The new object is written, then the
  plays are pointed at it, then the old objects go. `packed_bytes` on the play
  is null for a replay stored as it arrived, 0 for one that was looked at and
  kept as it is, else its packed length. `replay_bytes` stays the file's own
  size, and quotas count that.

The replay format (`native/crates/replay-codec`) undoes osu!'s LZMA, predicts
the presses from the chart's notes and codes what is left; reading it back
writes the LZMA again as osu! does. Every replay is rebuilt and compared before
its packed form is used, and one that would not come back byte for byte stays as
it is. Reading one needs the exact chart it was packed with, which is stored as
long as a play is on it. It takes about 0.3 s of CPU either way.

The addon is `backend/vendor/replay-codec/<platform>-<arch>.node`, built by
`build.sh` beside it and committed. It is separate from `mania-native`, whose
second SQLite must stay out of the server process. `trained-1.bin` is part of
the format: a change to it or to the model needs a new version byte, and the
old one has to stay readable.

## Retention and quotas

| Thing | Default |
|---|---|
| Incomplete reservations | 72 hours |
| Test-client scores | 7 days |
| Accepted beta imports | kept until the owner deletes them |
| Official-play timing | kept after the import is deleted, on the play's deleted row; removed with a withdrawal or the account wipe |
| Deleted plays | hard-deleted 30 days after `deleted_at`, except one an osu! play is rated from |
| Accepted submissions | folded into their play an hour after it arrived, with the replay's registry row; the ones that keep their row (manual entries) are collapsed after 3 days |
| Unreferenced replays and charts | collected 24 hours after their last write or the end of their last reference, whichever is later |
| Timing signatures | removed with their play |
| Security events | 30 days |
| Proof ids / grants | pruned on the maintenance sweep |
| Revoked credentials | 30 days after revocation |
| Refresh credentials | 30 days after idle expiry |
| Access tokens | 1 day after expiry once a newer one exists; the newest is kept until 30 days after expiry and until the installation has no usable refresh credential |

A pruned credential answers `invalid_token` rather than `token_expired` or
`token_revoked`. Keeping the newest access token while refresh still works is
what lets a client that slept past expiry hear `token_expired` and refresh.

| Budget | Default |
|---|---:|
| Replay file | 25 MiB |
| Single `.osu` | 8 MiB |
| Manifest / token body | 16 KiB |
| Reservations | 12 per minute per account |
| Authorization requests | 10 per minute per account |
| Incomplete submissions | 32 per account (unexpired only) |
| New stored bytes | 256 MiB per account per day |
| Retained file quota | 1 GiB per account (replays and uploaded charts) |

A chart uploaded with `PUT beatmap` is charged to its uploader in both byte
budgets even though it joins the shared pool, and the charge stays with the
first uploader while other users' scores keep it alive; charts seeded from the
site's own copy are free. The reservation counts the replay, the chart when
`needs_beatmap` is true, and the bytes the account's other unexpired
reservations still expect (each digest once). The same check runs again when
the bytes arrive (`429 daily_upload_quota_exceeded` /
`retention_quota_exceeded`, retryable), except for bytes already committed, so
an identical retry is never refused. The daily budget reads its own ledger
(`companella_upload_ledger`, two days kept), not the stored objects, so
deleting a play does not give the day's bytes back.

The site's proxy caps what it carries before any of this: 64 KiB for token,
revoke and the reservation, 32 MiB for each file upload, no body on the other
routes. With the defaults above those caps never bind; a backend limit set
above them is cut at the proxy. An upload must also finish within 4 minutes:
the proxy's upload hop stays under Node's 5-minute request timeout, which both
the frontend server (not configurable under Nitro's node-server entry) and the
backend apply, so a slow upload gets the proxy's own `504` instead of a cut
socket.

These are starting values to tune from measurement, not claims about what a
player needs or what the server can take.

## Testing

`backend/tests/companella-*.test.ts`, with generated fixtures in
`companella-fixtures.ts`. The LZMA fixture is one real encoder's stream so the
decoder is exercised against a genuine encoder; everything else is synthetic, so
no real player's replay is committed.

**Synthetic fixtures prove protocol, parser and matcher behaviour. They do not
prove compatibility with what the Companella client actually writes.** That
needs a capture sample from the app; see `../companella-operations.md`.

# Companella: where imports show

## Privacy

Imports are owner-scoped, with two public read-time views.

Every account's imports that pass the checks show on the tracker and on the
profile Recent tab (`public-feed.ts`), marked with the Companella icon. The
Discord Recent plays feed posts the same listed imports of the players a
channel lists, read through the same query (`discord/recent-plays.ts`); when
osu!'s copy of a posted import arrives later (same player, map and total within
the twin window), that copy does not post again. A play
shows only when it is in this environment, not deleted, from the native client,
with a `clear` review, `consistent_with_completed_play`, and its submission
`accepted`, while the mode is on and the beta admits the account, and while the
owner is active (or has no `users` row) or gone on osu! per `accountGoneOnOsu`.
An admin deactivation or wipe hides them. An import that is a run osu! also
delivered (`companella_plays.osu_twin`, see "Runs sent both ways" in
`architecture.md`) is skipped, so that run is listed once. The row is a lean tracker score with a stable
negative id derived from the import id and a `companella: { importId, replay, app }`
mark, where `app` is the sending installation's client id so the row shows that
app's icon (Companella or Hashi). It uses the official beatmap and set when the import's chart is the exact
official file (the priced beatmap id, else the same md5 match
`resolveExactBeatmap` makes), and otherwise a beatmap built from
`companella_local_charts` with id 0 and no link. Its stars and BPM are the
file's own, measured when the chart is stored (nomod star rating and main
BPM, so a 1.2x rate edit reads at 1.2x; charts stored earlier are filled by
the maintenance sweep). Its art is the covers of the official set the chart
matcher tied it to (a rate edit or other copy), else of the set the file
names in its own `BeatmapSetID` (osu!'s asset URLs either way, set still
unlinked); with neither, the profile shows the blurred generic header art,
its hue and framing picked per chart. The player comes from `users`,
else the installation's latest username; never the replay's player name. The
time is the play time clamped to the receipt time. The pp is the play's own
`companella_local_score_pp` value at the current pp version, shown for every
account; it enters no total except the restricted simulated pp. Tracker
snapshots merge these rows on read, only those played and received within the
score retention window (14 days), new ones go out live as their own
`companella_score` SSE event, and profile recent sections carry them in
`imports`. A reconnecting browser's replay of those events runs the same
listing rules again, so a play or owner hidden since is not sent. A play osu!
also delivered is listed once, as the osu! row, by the pairing kept on the
play (see "Runs sent both ways" in `architecture.md`): the osu! play its
replay names, else the nearest passed osu! play of the same official map
within 5 minutes (a stable replay saved locally carries no id; a lazer one
carries lazer's own id in its score details). The tracker applies
its own match to rows arriving live in either order. Nothing is written to `score_events`, a `live_event_log` score ref,
`users`, rosters or any official projection. A listed play whose chart is
exactly an official file has `replay: true` and a Watch button, since the
replay page charts it with osu!'s copy of the map; a rate edit or a chart
osu! does not have shows without one. When the play is listed as its osu!
row instead, that row's `companellaTimed` mark carries the `importId`, and
Watch opens the import where osu! kept no replay of its own.

An account osu! itself turned away also shows its imports on its public
profile, because nothing else can add a play to that page. That means
`isAccountGoneOnOsu`: inactive, and either restricted at sign-in
(`restricted_at`) or recorded missing from an osu! 404 lookup. An admin
deactivation on this site (`admin:` reasons) and the permanent wipe are this
site's own decisions, so those imports stay private.
`GET /api/integrations/companella/public/players/<id>` (`public-profile.ts`,
no bridge token) answers only for such an account that is also still admitted
by the beta allowlist, and only with plays that passed every check the preview
requires, read from the stored preview: completed, clear review, supported
analysis, a recognised chart. A weaker repeat of a counted play still shows;
it only lost the deduplication. It pages newest first until
it has up to 100 counted plays, and sends the play, its MSD/SSR and the
preview's per-keymode overall, never the replay, the chart bytes, the
installation, or any private explanation.

Beta membership gates starting a connection only: `authorize/request`,
`authorize/detail` and `authorize/approve`. An account taken off the allowlist
keeps everything else on `manage/*` over its own data (installations list,
rename, revoke, revoke-all, submissions, score detail, replay, chart, delete,
preview, security events), and `/companella` shows it that data under "This
account is not in the Companella beta." so it can revoke and delete. `GET
manage/installations` returns `{installations, allowed}` for that page. Its
native requests are refused with `403 account_not_allowed` and its refreshes
with `invalid_grant`. `manage/installations/clear-revoked` takes the owner's
revoked connections off that list (`cleared_at`); the rows stay, since imports
and security events still name them. `GET manage/submissions` carries each
stored play as `play`, the same row the profile's Recent tab draws
(`readOwnCompanellaScoreRows`), test and held imports included, so the page
lists them ten at a time with the profile's row and popup. Native `GET /me`
also returns `avatar_accent`, the site's colour for the player's avatar, or
null until it has been measured.

Replays live under `integrations/companella/<environment>/replays/<owner>/…` in
the private replay-cache bucket, behind unguessable content-addressed keys, and
are read through the owner-scoped `/api/companella/replay` route, which
authorizes before a byte moves and answers `404` for a foreign id (a `403`
would confirm the score exists). They never enter the public upload flow, the
community listing, or any shared cache, and the `companella_score` SSE event
carries the play, never the replay: every private response is `no-store`. A
play with `replay: true` above is also served publicly by
`GET /api/integrations/companella/public/replays/<id>`
(`readPublicCompanellaReplayKey`), checked fresh on each request, so a play
that is withdrawn, held or deleted closes at once.

## Map Scores boards

The map card's Scores tab (`features/map-scores.ts`, `/api/snapshots/map-scores`)
lists every tracked player's best play on one map. With the integration on,
`map-board.ts` adds the imports on that map's own file: a chart whose md5 is
the checksum osu! gave for the map, the cached file's md5, or an earlier
revision of that file with the same notes (`same_chart_md5s`). A cached file
osu! has since replaced is not read, since its notes may differ. A copy of
the map in another file (an unsubmitted pack's, a renamed difficulty) counts
too (`boardCopies`): the chart matcher's `strict_note_rate_copy`, matched
against the file the map has now (`beatmap_chart_families.file_hash`),
differing at most in the BPM its header names and in OD when the copy's is
the higher one. A copy at another rate (a rate edit, 0.5x to 2.0x) is the map
played at that rate: its plays are read as DT or HT at the file's rate times
the play's own (`atCopyRate`), so a play on a 1.2x file stands on the DT board
at 1.2x beside lazer's custom rates. Copies with other scroll speeds or breaks
and copies with a lower OD are different charts and stay off. An import shows under
the feed's listing rules (see "Privacy"), and its owner must not be an
inactive account, like the board's osu! plays: the feed's exception for
accounts osu! turned away is about their own profile.

The board's own rules then apply to an import as to an osu! play: ranked on
305-weighted accuracy from its judgement counts (an admin's manual entry
without counts on its accuracy), HT/DC and NF under the rest, EZ, a
custom rate and the snipe boards' refused mods off, one row per player. An
import takes a player's row only by standing higher than their osu! best, so
a run sent both ways (equal counts) is listed once, as osu!'s row. An import
row carries the feed's negative score id and a `companella` mark
(`importId`, `replay`, `app`); the board draws the sending app's icon, and the
play card opens the import, its replay when the replay is public. Nothing is
written to `player_activity_maps` or any other table: excluding, holding or
deleting an import takes it off on the next read (the endpoint is cached for
a minute).

The Mania Tracker API reads the same board with the same access
(`companellaBoardAccess`): `GET /api/public/v1/beatmaps/{id}/scores` lists
imports under the rules above, so one the site's board leaves off is left
off there too. An import's row has `imported: true` and a null `scoreId`
(the feed's negative id is no osu! score); the import id, replay and app
mark stay off the API.

The native API reads the same board too. `GET charts/{md5}/leaderboard`
(`companella:installation:read`, 60 reads per account per minute) resolves
the md5 with `resolveMapByMd5`: the cached current file first, else, for a
chart sent through an app, the map the upload names or the chart matcher tied
it to, kept only when the md5 is one of that map's file md5s (the set the
board reads). A map whose file the site never cached and nobody sent stays
unknown. It answers the top
50 plus the token's own row as `self` when it falls outside them;
`unknown_chart` when neither finds the map. A copy's md5 answers the board
of the map it is a copy of (`resolveBoardMapByMd5`; live spectating keeps
`resolveMapByMd5`, since a copy can sit at another offset), and a rate copy's
md5 that map's DT or HT board unless the request names a `speed` (`speed=` is
the usual one). An accepted receipt's
`leaderboard` is the play's standing (`getImportBoardStanding`): the
player's position, the board's size, and whether this play is their best,
on the map it was priced on, else the one its md5 resolves to. It is there
from the moment the receipt is accepted, since the board reads the import
itself rather than waiting for osu!'s copy (which the poll hold delays until
the session ends).

### Mod boards

The native board also serves mod boards (`?speed=dt|ht&mods=IN,HO,NR`); the
site's Scores tab is the usual one. `features/map-board-bests.ts` decides
which boards a play counts on (`boardPlacementFor`): DT/NC or HT/DC at any
rate files on the `dt` / `ht` board, a play at a default rate (1, 1.5, 0.75)
also on the usual mix, each under its exact set of Invert, Hold Off and No
Release. EZ, Random, Dual Stages, Difficulty Adjust, Constant Speed, the
rate-changing mods and a foreign key mod keep a play off them all; Mirror and
the visual mods are ignored. osu! plays come from `map_board_bests`, each
player's best per map per board (half time and No Fail under the rest, each
one more step down, then accuracy),
filed at ingest, one row per map, board and player, which the site's Scores
tab reads too. A one-time boot pass seeded it from the archived day-bests and the
retained `score_events`; since `player_activity_maps` kept one play per map
per day (the best by pp), older Invert or half-time plays only appear where
they were a day's best. Removing a play, an account wipe and deleting a
country clear its rows. Imports are placed by the same rule at read time and
merged in per player. A receipt's board is the one the play's own mods
select: its speed board when it has a speed mod, else the usual mix, under its
note mods.

## Activity

A regular player's Activity tab (`features/activity.ts`: the year calendar,
a day's detail and the available years) counts their listed imports beside
osu!'s plays, read at request time under the feed's listing rules; nothing is
written to `player_activity_score_refs`, `player_activity_days` or
`player_activity_maps`. An import counts on the map it is the exact file of,
else the official map it is a copy of, else its own chart (counted, never
listed, like on restricted profiles), and always as a passed play.

A run sent both ways counts once, as osu!'s play: the calendar leaves out
every import paired with an osu! play (see "Runs sent both ways" in
`architecture.md`), as every other list does, so the app's copy drops out
once osu!'s arrives (after the poll hold, for a Hashi session). A map played only through the app is listed
in the day's maps from its best import (pp, then accuracy) and the map's own
metadata. A player tracked in no country takes their profile's country, so
someone who only plays through the app still has a calendar, and a year with
no plays still opens when they have plays in another. Imports are read for
the asked range only, and the years from a lean per-minute read. Team activity
(`readActivityForMembers`) reads osu!'s plays only.

## Live presence

For Hashi, the owner's own companion app, which connects with its own
`mania-bridge` client id (same flow and scopes as Companella) so Settings lists
it as its own integration. Companella itself only submits plays
and never sends presence, so none of this is in the client guide, the OpenAPI
spec or `/companella/docs`; the app's own copy of the contract is `PRESENCE.md`
in its repo.

With the opt-in `companella:presence:write` scope the app sends what the
player is doing in osu!, and the profile shows it under the name ("Playing
<map>", "In song select") and the pp rankings beside it. The scope is not in
the default grant: the app requests it at connect time only while the player
has sharing turned on, and a credential without it gets `403
insufficient_scope`. `/capabilities` lists the scope in `scopes_supported` and
the limits below in its `presence` block; the app sends nothing until the
scope is listed.

`PUT /api/integrations/companella/v1/presence`, same DPoP auth as the other
calls:

```json
{
  "game_client": "lazer",
  "state": "playing",
  "ruleset": "mania",
  "beatmap": {
    "md5": "0123456789abcdef0123456789abcdef",
    "beatmap_id": 123,
    "artist": "…", "title": "…", "version": "…", "creator": "…",
    "key_count": 4
  },
  "mods": ["DT"],
  "rate": 1.5,
  "started_at": "2026-10-02T18:00:00Z"
}
```

- `state` is one of `menu`, `song_select`, `playing`, `results`, `editing`,
  `spectating`, `watching_replay`, `multiplayer`, `idle`; anything else is
  `400 unsupported_state`. `watching_replay` is a play on screen that is not
  live. Older sites refuse it, so the app sends it only when the manifest's
  `presence.states` lists it, and `spectating` otherwise. Unknown keys are
  ignored. There is no pause state: a paused play stays `playing`
  with the same `started_at`.
- `ruleset` is the mode osu! is in: `osu`, `taiko`, `fruits` or `mania`. The
  site shows the map only for `mania`.
- `beatmap` is read only in `song_select`, `playing`, `results`, `editing`,
  `spectating` and `watching_replay`, and `md5` is required when it is present. `beatmap_id` is null
  for a map osu! does not know. When the md5 is a map the site has, the site
  shows its own names for it; otherwise the four text fields as sent, cut to
  256 characters.
- `mods` is at most 32 acronyms of up to 8 characters; `rate` is 0.5 to 2.0
  or null; `started_at` is read only while `playing`.
- `player` (`{"username": "…"}`, optional) is whose play is on screen, read
  only in `spectating` and `watching_replay` and cut to 256 characters. A
  malformed or empty one is dropped, not refused. The profile names that
  player, except on a replay of the profile's own player.

Send on every change of state or map, plus the same body every 30 s. The site
drops a player 90 s after the last send. Keep at least 2 s between sends; a
faster one is `429 rate_limited` with `retry_after` (seconds) in the body and
a `Retry-After` header. `DELETE` on the same path ends it at once (osu!
closed, sharing turned off, the app quitting) and is never rate limited. Both
answer `204` with no body. Revoking the installation also ends it.

It is held in the serving process's memory (`presence.ts`), never in the database: one
entry per player, the latest installation's, gone 90 s after the last send, on
`DELETE`, or the moment the installation is revoked or blocked. A restart
forgets everyone until their next heartbeat.

A change goes out as a `companella_presence` SSE event, `{user_id, presence}`
with `presence: null` when it ends. The event is country-less (every stream
gets it) and is broadcast without being written to `live_event_log`
(`LiveEventLog.broadcast`, sequence 0, sent with no `id:` line so it never
moves a browser's resume cursor). A heartbeat that changes nothing sends no
event. Pages read `GET public/presence` once, and again on every reconnect,
then follow the events (`src/lib/companella-presence.ts`).

Shown publicly under the same account rule as the feed: admitted by the beta,
and active or gone on osu! itself, never switched off by this site. The md5 is
resolved to the official map the way `resolveExactBeatmap` does it, and the
site's own names replace the client's; an unknown map shows the client's text,
cut to 256 characters with control characters removed. The map is dropped for
a ruleset other than mania and in states with no map. The md5 is never sent
out. Nothing here touches scores, rankings or any projection.

### Holding recent-score polls

While a player's presence is live, `poll-hold.ts` holds their
`reconcile_user_recent_scores` poll: the app already sends each play as it
ends, and osu! keeps 24 hours of passed plays, so one poll after the session
covers it. The poll is held, never dropped, because it is what makes those
plays official. The hold is a `live_meta` row (`recent-reconcile:bridge-hold:<id>`)
since presence is in the serving process and the poll runs in the worker; it
is written when a presence appears and removed when it ends (the app closed,
or 90 s without a heartbeat), so heartbeats write nothing; a player's start and
end writes run in order. The poll job defers while it is held, re-checking
every 15 minutes, so an ending that lands mid-check is still picked up. Ending
the hold pulls the pending poll forward, or queues one if the feed never saw
the session but the app sent a play during it. No poll is held past 18 hours
after the player's last poll (or the hold's start, when later), like the
closing poll, so a play from before the session cannot fall out of osu!'s
window; and a hold 18 hours old is removed, so one an ending failed to remove
cannot hold that player's polls for good. The serving process ends every hold when it starts, since
its presence memory is empty; an app still open starts a new one on its next
heartbeat. Only players with "Share what I'm playing" on send presence, so only
they are held.

## Bug reports from the app

`POST /api/integrations/companella/v1/bug-reports` (also on `api_base_url`)
files a report on the admin bug board with the app's log attached, so a player
never has to find the log file by hand. `/capabilities` advertises it as
`bug_reports` (`max_log_bytes`, `body_chars`, `kinds`), null while the
integration is off.

Auth is optional. With the usual DPoP token and proof (any scope) the report
belongs to that account and its replies are read on `/report`; a token that is
sent must verify, so a stale one gets the usual 401 rather than an anonymous
report. Without credentials it is anonymous, on the open form's per-address
window (the proxy forwards the caller's address for this route only).

```json
{ "body": "10 to 4000 chars", "kind": "bug", "context": { "hashi": "0.1.9" }, "log": "optional, at most 1 MiB" }
```

`context` is the same flat object the site's form sends. The log is stored as
`bug-reports/<id>/0/bridge.log` in the private bucket and recorded like any
other attachment; a log that fails to store leaves the report standing with
`log_attached: false`. The answer is `{ ok, id, duplicate, log_attached,
replies_url }` (`replies_url` null for an anonymous report). Errors use the
envelope: `400 invalid_report`, `413 payload_too_large`, `429 rate_limited` or
`too_many_reports`. `pagePath` is always `/hashi`.

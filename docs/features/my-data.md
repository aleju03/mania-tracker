# My Data

A signed-in player's personal dashboard at `/my-data`. The skill rating card on it is documented in [skill-ratings.md](skill-ratings.md).

## Summary and feeds

`backend/src/features/my-data.ts` adds no table of its own. Endpoints: `/api/my-data/{summary,dashboard,feed,top-plays,skills,insights,imports}`.

- `getMyDataSummary`: stats an osu! profile does not show (personal records, a play-rhythm clock bucketed in the country's timezone, a mods fingerprint, key/card/goal counts), on a 30s per-user cache. Its plays, passes, active days, sessions, first and last day, biggest day, longest streak and rhythm clock count the app-sent plays osu! never got (`readCompanellaFeedPlayTimes`: every listed import by the day it was played, the ones osu! also delivered left out by the pairing kept on the play; read from the listed index, on the profiles read thread), the same plays the Tracked tab adds. Those days run midnight to midnight in the player's country's timezone (`getCountryTimezone`, UTC without one), like the Activity tab's. Top plays, pp gained and the mods fingerprint stay osu! plays only.
- `getUserTrackedFeed`: the player's tracker feed over `player_activity_score_refs` joined to `score_events`. Unfiltered and in play order (how the page opens), the count and the order come from the refs in memory and only the page's plays are joined; a filter or another sort joins the whole history in SQL.
- `getUserTopPlaysFeed`: the player's durable `top_play_events`.

The page (`MyDataPanel.tsx`) paints its header from `summary` alone, then asks for the first tracked page, the first top plays page and `skills` side by side, and for `insights` once both pages are in. An untracked player gets only the summary. `/api/my-data/dashboard` (all four in one answer) is no longer called by the frontend.

## Insights

`my-data-insights.ts`, on its own endpoint (`/api/my-data/insights`) and a 60s cache so the feed paints first. Four bounded per-user reads, no new table:

- **Play diet**: how many analyzed plays (the `plays_json` pool) carry each chart-analysis pattern tag, per keymode, using the same tag rule as the pattern ratings.
- **Session shape**: `player_activity_score_refs` folded on the 45-minute session gap `activity.ts` uses. A span runs from first play to last play, so it understates by the last map's length.
- **Grind record**: the most-played map by `player_activity_maps.play_count`. The page reads it from the summary (`highlights.mostPlayed`, off the same packed read as the refs), so the tile paints with the header; the copy in `insights.grind` is only for a frontend build from before that.
- **Judgement fingerprint**: MAX:300 ratio, MAX share, misses per 1k notes and accuracy per keymode, from `player_activity_maps.best_statistics_json`. Accuracy is recomputed from judgement counts so stable and lazer compare. It reads the activity projection rather than `score_events`, because raw scores are pruned after `SCORE_EVENT_RETENTION_DAYS` (14). The cost is that a row is the best play per map per day, so the numbers read slightly cleaner than a true average. The card states its sample size and how far back it reaches.

## Removing tracked plays

Any tracked player, top 100 included, can remove their own tracked plays from the Tracked tab and stop tracking, keeping or removing what was recorded. A single osu! play can be removed only on a graveyard or loved map (either the map's or the set's stored status, with neither ranked, approved or qualified, since one of them can be stale; `backend/src/shared/removable-score-status.ts`), or when osu! itself does not rank the play (`isUnrankedPlay`: the stored score has no pp and either `ranked` false or, since osu! sends `ranked` true for every play on a ranked map, a finished play whose mods keep it off the snipe boards, as with a lazer custom rate), since ranked plays also feed top plays, snipes, the profile best list and the maniacard. A removed play also leaves the map's Scores boards. The Tracked tab also lists the plays an app (Companella, Hashi) sent that osu! never got, merged into the page by the feed's sort (`getUserTrackedFeed`) under a `companella:<import id>` identity; any of them can be removed, which deletes the import; removing osu!'s copy of an app-sent play (on a graveyard or loved map) deletes the import behind it, and "Remove all" deletes every listed import. "Remove all" and stopping tracking take everything. A removed play never comes back through ingest, except when its score link is submitted again (`forgetOwnScoreRemoval`), which only works for loved plays since graveyard ones have no osu! score page. Each action needs a 1.2s hold (`RemovePlaysSheet.tsx`).

`own-score-removal.ts` deletes the play's `score_events` rows and its activity projection (`player_activity_score_refs`/`days`/`maps`) and writes a `user_removed_scores` row that ingest and the osu! recents load check, so the play is never recorded again. The row also matches on beatmap plus `ended_at`, covering an official copy of a play first stored without an id. Skill ratings drop the play too: the skill compute filters `user_removed_scores` out of every input, retained evidence included (`backend/src/shared/own-removed-scores.ts`), and removal clears the play's `unrated_plays` and recovered-score rows and queues a recompute. Before that, a removed play stayed on Skills; the one-time boot step `ensureOwnRemovedSkillsRecomputed` puts a "remove all" back (boards from the stored skill copy, removal row lifted) for players tracking again, then recomputes everyone with removals. The compute ignores removals until it has run. Endpoint `/api/my-data/remove-scores` (bridge-gated, `{ all: true }` or up to 200 `scoreIdentities`).

## Imported plays

The Imported plays tab (`ImportedPlays.tsx`, backend `own-imports-list.ts` and `own-imports.ts`) lists the plays that came from replays the player already had, by the player name on the replay: Hashi's local import and replays an admin imported for them (`capture_kind` `local_import` or `manual_import`). A play an app sent as it was played stays on the Tracked tab only. The tab is there with no imports too; a player who is not tracked has no tabs and sees the list under the opt-in card once they have imports.

- `GET /api/my-data/imports` gives every name with its play count, and a page of plays, newest first, filtered by `name` (as the replay spells it) and `q` (title, artist or difficulty). It goes through all of the player's imports, so it runs on the profiles read thread (`own-imports-list.ts`); turning a page sends `pageOnly=1`, which leaves out the names and the total the page already has. Held plays are listed and marked "Not counted", without a reason. Plays an admin removed are not listed.
- Single plays go through `remove-scores` under their `companella:<import id>` identity.
- `POST /api/my-data/remove-imports` takes one `name` or `all: true`, never neither. It removes up to 100 plays or 5 seconds of them per call and answers how many are left; the page calls again until none are, counting down in the sheet. A page closed halfway leaves the rest listed, and the settle job rates what is left. A deleted play's receipt stays closed, so Hashi cannot send it again.

## Fresh start

"Fresh start" at the foot of My Stats starts a tracked player over (`skill-reset.ts`, bridge-gated, behind the same 1.2s hold), with no undo. The sheet offers three sizes:

- **Dans** (the default, `POST /api/my-data/reset-dans`) deletes the dans and their history and writes a `player_dan_resets` row. The MSD ratings, their plays and their history stay: the stored rows lose their dans in place and history entries that only recorded a dan change are dropped. From then on only plays set after `reset_at` are dan evidence, in the skill compute, the dan sweeps, the clears list, course and practice clears and app imports (`loadDanReset`). An older play can still be the one that rates its chart, so a later, weaker clear of the same chart stands for the dan as a stored `danAttempts` entry.
- **Dans and ratings** (`POST /api/my-data/reset-skills`) deletes the stored ratings, dans, rating history, unrated list and merged import ratings, and writes a `player_skill_resets` row. From then on only plays set after it count at all: the skill compute filters every input by it (osu!'s top plays, tracked plays, the archive, recovered scores), and so do course and practice clears and app imports.
- **Everything + my plays** is the second one followed by the "Remove all" above.

The read side is `backend/src/shared/skill-reset.ts`, mirrored in `skills-core` and `skills-io`. Dans count from whichever of the two resets came later, and resetting again moves the date forward. A compute already running when either lands fails its guarded write and retries. Tracking, pp, the activity pages and the verified clears board do not change. The two endpoints are separate so that a backend without the dans-only one answers 404 instead of resetting everything.

A play read back out of the activity archive is dated midnight of its UTC day, so `day_identities_json` keeps the identities of the plays already set on the day of the reset, and only those count as older on that date.

## Stopped, pending and deleted screens

`TrackingStateScreens.tsx` draws what a player sees once they stopped tracking or asked for a deletion: a pencil doodle (`TrackingDoodles.tsx`, on the shared `ui/Pencil.tsx` primitives the offline screen uses), one line on the state, and the way back. "Track my plays again" on a stopped account is the usual roster opt-in. On a finished deletion it calls `restartAfterSelfDeletion` (`self-deletion.ts`, action `restart` on `/api/my-data/self-deletion`), which lifts the takedown like an admin restore and then opts the player into their country's roster; the profile refills from what osu! still serves, and nothing deleted comes back. It only works on a deletion the player asked for, once every step of it finished, and never on an admin takedown. An account that was restricted or missing before the request comes back as it was. The player's own profile page shows the same deletion screens; other visitors read "Player not found.", the same as for a name that never existed.

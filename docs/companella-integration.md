# Companella integration

The Companella score-import beta: a native osu! companion app sends completed
osu!stable and osu!lazer mania plays to Mania Tracker over an authenticated HTTPS API. The owner
of the account sees them on `/companella`; plays that pass every check also
show on the tracker and on the player's profile Recent tab (see "Privacy").

**Status: on in production.** The code default for `COMPANELLA_MODE` is `disabled`;
production sets `enabled`. Nothing in this integration affects snipes, packs, goals or any
official projection, with one exception: an import's key-press timing can stand
in for the accuracy estimate of the official play osu! delivered for the same
run (see "Timing for official plays"). Checked imports also count toward
every player's skill ratings (MSD, patterns and Dan) through a saved merge
(see "Skill credit for regular players"), rank on a
map's Scores board beside osu! plays, on the site and in the Mania Tracker
API's `/beatmaps/{id}/scores` (see "Map Scores boards"), and count on
the profile's Activity tab (see "Activity"). Two things of the player's own follow
from those: dan and rating goals read the merged rating the profile shows,
per-map goals count a listed import on the map's file or a copy of it, and
the My Stats play counts, days and streak count the listed imports (see
`features/profiles-rankings.md` and `features/my-data.md`); pp and rank
goals stay on osu! plays. Simulated pp remains limited to accounts
osu! turned away (see "Simulated pp for restricted players"); a public row
may show the play's own pp beside it. See
`companella-operations.md` for the rollout switch and
`companella-client-guide.md` for the client contract.

These files are the maintained reference for how it works. They do not describe
the Companella app itself, which is a separate project.

Read only the file for your area:

| File | Sections |
| --- | --- |
| [companella/architecture.md](companella/architecture.md) | What it is not, Shape, Modules, Connecting an installation, How a play is stored, Retention and quotas, Testing |
| [companella/submissions.md](companella/submissions.md) | Submitting a play, Validation, Timing for official plays: processing retries, key presses, Etterna plays |
| [companella/analysis.md](companella/analysis.md) | Chart identity and rates, Analysis and the experimental preview |
| [companella/surfaces.md](companella/surfaces.md) | Privacy, Map Scores boards, Activity, Live presence, Bug reports from the app |
| [companella/skill-credit.md](companella/skill-credit.md) | Skill credit for regular players: charts osu! does not have |
| [companella/restricted-players.md](companella/restricted-players.md) | Simulated pp for restricted players |
| [companella/local-imports.md](companella/local-imports.md) | Local imports |
| [companella/admin-and-servers.md](companella/admin-and-servers.md) | Admin replay imports, Admin manual entries, Mamestagram plays, ppy.sb plays, Torii plays |

A section named in quotes ("Privacy") is in the file listed beside it here.

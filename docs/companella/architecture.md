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
    +-- the ordinary job queue: one submission per job, one lane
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
| `artifacts.ts` | Staged/committed object registry. An object stays while something points at it; the rest is collected. |
| `charts.ts` | Exact chart bytes, parsed facts, shared-pool consent. |
| `chart-matching.ts` | Read-only relationship lookup and the directional rate. |
| `lzma.ts`, `replay-file.ts` | Bounded LZMA1 and `.osr` parsing. |
| `validation.ts` | Identity, completion and the mod capability matrix. |
| `replay-timing.ts` | Judges the replay's key presses: the Wife3 goals the rating runs at, and the header check. |
| `admin-accounts.ts` | The admin list behind the Players tab on `/admin/bridgers`: every account that has used Companella, and one account's plays. |
| `usage.ts` | Aggregate usage of the Companella app alone (its own client id, never Hashi or the test client) behind `GET /api/admin/companella/usage`, for `/companella/usage`. Names no player. |
| `account-blocks.ts` | The admin block: an account caught cheating stops connecting and sending plays, and its connections are revoked. |
| `skill-overlay.ts` | Public skill ratings (MSD, patterns, Dan) for active osu! accounts: checked imports combined with retained official evidence at read time. |
| `skill-merge-store.ts` | How the saved merge is stored: the imports' overlay over the official pool, rebuilt on read. |
| `slim-storage.ts` | The maintenance pass's rewrites of older rows into their smaller form (merges, accepted submissions, analyses, previews). |
| `local-charts.ts`, `local-chart-id.ts` | Imports on charts osu! does not have: the eligibility rule, the 1.0x chart analysis job, per-player families, and the map card behind `GET /api/companella/local-charts/<id>`. |
| `map-board.ts` | The imports on one map's own file for its Scores board, and the map a chart md5 is the current file of. |
| `poll-hold.ts` | Holds a player's recent-score polls while Hashi's presence is live, and polls once when it ends. |
| `official-timing.ts` | Stores an import's timing for the official play osu! delivers for the same run, and pairs and clamps it for the skill compute. |
| `local-import.ts`, `local-import-limits.ts` | Local imports: plays the game had already saved on the player's computer, sent from the app. The check before sending, a chart named by md5 alone, the batch's rating pass, and their own limits (see "Local imports"). |
| `local-import-runner.ts` | Works through waiting local imports, one player at a time in turn. |
| `native-analysis.ts` | An import's chart work through the Rust addon, and when its numbers may be used. |
| `ownership.ts` | Whether a local import is another player's, looks made up, or is past what the player has shown, and the admin's decisions on names. |
| `timing-match.ts` | The press-timing signature two plays are compared by, and the test for generated presses. |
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

## Retention and quotas

| Thing | Default |
|---|---|
| Incomplete reservations | 72 hours |
| Test-client scores | 7 days |
| Accepted beta imports | kept until the owner deletes them |
| Official-play timing rows | kept after the import is deleted; removed with a withdrawal or the account wipe |
| Deleted score rows | hard-deleted 30 days after `deleted_at` |
| Accepted submissions | collapsed after 3 days: replay and chart sha256 read from the score row, the manifest keeps only what no column holds |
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

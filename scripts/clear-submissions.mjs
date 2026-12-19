import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, parseEnv } from "node:util";

// The Clear videos queue and the Add plays form of /admin/players from the
// command line: list what was sent in, enter a play, mark it added or
// dismissed, delete an entry. Calls the backend's admin routes, on the VPS
// over SSH like bugs:pull, or on the local dev backend with --local.
//
// `add` only prints the draft and its checks unless --yes is given, and
// refuses a draft whose checks fail unless --force is given too.

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const ADMIN = "/api/admin";
const MANUAL = `${ADMIN}/companella/manual-scores`;
const COUNT_KEYS = ["count_geki", "count_300", "count_katu", "count_100", "count_50", "count_miss"];
// Submission states that will not change on their own.
const SETTLED = new Set(["accepted", "rejected", "quarantined", "deleted", "expired"]);

const USAGE = `Usage: npm run clears -- <command> [options]

  list [--status open|done|dismissed|all]   What players sent in
  entries <player>                          Plays entered by hand for a player
  add [options] [--yes]                     Draft a play; --yes enters it
  dismiss <id> | reopen <id> | done <id>    Move a submission
  delete <player> <entry id> --yes          Delete an entered play

add options:
  --submission ID     The sent-in video; fills --video and is marked added after
  --player NAME|ID    Whose play it is (required)
  --map BEATMAP_ID    (required)
  --date YYYY-MM-DD   (required)
  --accuracy PERCENT  As the results screen shows it (required)
  --client stable|lazer   Defaults to stable
  --mods HD,MR        None is NoMod
  --counts A,B,C,D,E,F    MAX,300,200,100,50,miss
  --omit-counts       Check the counts but leave them out of the entry
  --combo N  --score N  --video URL
  --force             Enter it even though a check failed

  --local             Use the local dev backend instead of production
  --remote TARGET, --remote-dir DIR   As in bugs:pull`;

/** "5657,2890,545,84,6,130" as the route's judgement fields. */
export function parseCounts(value) {
  const parts = String(value).split(",").map((part) => part.trim());
  if (parts.length !== 6 || parts.some((part) => !/^\d+$/.test(part))) {
    throw new Error("--counts takes six whole numbers: MAX,300,200,100,50,miss.");
  }
  return Object.fromEntries(COUNT_KEYS.map((key, index) => [key, Number(parts[index])]));
}

/** Notes and holds of a .osu file. */
export function countNotes(osu) {
  const lines = (osu.split(/\[HitObjects\]/)[1] ?? "").split(/\r?\n/).filter((line) => line.trim());
  const holds = lines.filter((line) => (Number(line.split(",")[3]) & 128) !== 0).length;
  return { objects: lines.length, holds };
}

/** What is wrong with a draft, and what is only worth knowing. */
export function checkDraft({ accuracy, client, mods, counts, omitCounts }, notes) {
  const problems = [];
  const warnings = [];
  if (!counts) return { problems, warnings: ["No counts given, so neither the accuracy nor the map version was checked."] };
  const v2 = client === "lazer" || mods.includes("V2") || mods.includes("SV2");
  const [max, great, good, ok, meh, miss] = COUNT_KEYS.map((key) => counts[key]);
  const total = max + great + good + ok + meh + miss;
  if (total === 0) return { problems: ["The counts are all zero."], warnings };
  const top = v2 ? 305 : 300;
  const exact = (100 * (max * top + great * 300 + good * 200 + ok * 100 + meh * 50)) / (total * top);
  if (Math.abs(exact - accuracy) >= 0.006) problems.push(`The counts give ${exact.toFixed(3)}%, not ${accuracy}%.`);
  else if (!omitCounts && exact < accuracy - 1e-9 && Number.isInteger(accuracy)) {
    warnings.push(`The counts give ${exact.toFixed(3)}%. A course is judged on that, so a ${accuracy}% bar is missed; --omit-counts enters the shown accuracy.`);
  }
  // ScoreV2 and lazer judge a hold's head and tail apart.
  const expected = notes ? notes.objects + (v2 ? notes.holds : 0) : null;
  if (expected == null) warnings.push("The map's file could not be read, so its note count was not checked.");
  else if (expected !== total) problems.push(`The counts add up to ${total}, but this map has ${expected}. Probably another version of it.`);
  return { problems, warnings };
}

// Runs on the VPS, sent over SSH stdin, so the admin token never leaves it.
async function remoteRequest({ method, path, body }) {
  const { readFile } = await import("node:fs/promises");
  const { parseEnv } = await import("node:util");
  const env = parseEnv(await readFile(".env", "utf8"));
  if (!env.LIVE_ADMIN_TOKEN) throw new Error("Production backend/.env has no LIVE_ADMIN_TOKEN.");
  const response = await fetch(`http://127.0.0.1:${Number(env.PORT || 7227)}${path}`, {
    method,
    headers: { authorization: `Bearer ${env.LIVE_ADMIN_TOKEN}`, "content-type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(60_000),
  });
  process.stdout.write(JSON.stringify({ status: response.status, body: await response.json().catch(() => null) }));
}

function shellQuote(value) {
  return `'${String(value).replaceAll("'", "'\\''")}'`;
}

function overSsh(remote, remoteDir, request) {
  if (remote.startsWith("-") || /[\s\0]/.test(remote)) throw new Error("Invalid SSH target.");
  const path = remoteDir.startsWith("~/") ? `"$HOME"/${shellQuote(remoteDir.slice(2))}` : shellQuote(remoteDir);
  const source = `(${remoteRequest.toString()})(${JSON.stringify(request)}).catch((error) => { console.error(error.message); process.exitCode = 1; });`;
  return new Promise((done, reject) => {
    const child = spawn("ssh", ["-T", "-o", "BatchMode=yes", "-o", "ConnectTimeout=15", remote,
      `cd ${path} && node --input-type=module`], { stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timeout = setTimeout(() => { child.kill(); reject(new Error("The backend did not answer in 90 seconds.")); }, 90_000);
    child.stdout.setEncoding("utf8").on("data", (chunk) => { stdout += chunk; });
    child.stderr.setEncoding("utf8").on("data", (chunk) => { stderr += chunk; });
    child.on("error", (error) => { clearTimeout(timeout); reject(error); });
    child.stdin.on("error", () => {});
    child.on("close", (code) => {
      clearTimeout(timeout);
      if (code !== 0) return reject(new Error(`SSH request failed (${code}): ${stderr.trim()}`));
      try { done(JSON.parse(stdout)); } catch { reject(new Error("Production returned invalid JSON.")); }
    });
    child.stdin.end(source);
  });
}

async function readEnv(path) {
  try { return parseEnv(await readFile(join(ROOT, path), "utf8")); }
  catch (error) { if (error.code === "ENOENT") return {}; throw error; }
}

/** One admin request; throws with the backend's error code unless it answered 200. */
async function createClient(values) {
  const env = await readEnv("backend/.env");
  let send;
  if (values.local) {
    const base = `http://127.0.0.1:${Number(env.PORT || 7227)}`;
    send = async ({ method, path, body }) => {
      const response = await fetch(`${base}${path}`, {
        method,
        headers: { authorization: `Bearer ${env.LIVE_ADMIN_TOKEN ?? ""}`, "content-type": "application/json" },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      return { status: response.status, body: await response.json().catch(() => null) };
    };
  } else {
    const remote = values.remote || process.env.LIVE_DB_SYNC_REMOTE || env.LIVE_DB_SYNC_REMOTE;
    if (!remote) throw new Error("Set LIVE_DB_SYNC_REMOTE in backend/.env or pass --remote USER@HOST.");
    const dir = values["remote-dir"] || process.env.LIVE_DB_SYNC_REMOTE_DIR || env.LIVE_DB_SYNC_REMOTE_DIR || "~/apps/mania-hub/backend";
    send = (request) => overSsh(remote, dir, request);
  }
  return async (method, path, body) => {
    const response = await send({ method, path, body });
    if (response.status !== 200) {
      throw new Error(`${response.body?.error ?? response.body?.result ?? "request failed"} (HTTP ${response.status})`);
    }
    return response.body;
  };
}

function describeEntry({ submissionId, state, errorCode, entry, beatmap }) {
  const counts = entry.judgements ? Object.values(entry.judgements).join("/") : "no counts";
  return `${submissionId}  ${state}${errorCode ? ` (${errorCode})` : ""}  ${entry.playedAt.slice(0, 10)}  `
    + `${(entry.accuracy * 100).toFixed(2)}%  ${entry.mods.join("") || "NM"}  ${counts}  `
    + `${entry.beatmapId} ${beatmap.title ?? ""} [${beatmap.version ?? ""}]  ${entry.videoUrl ?? ""}`;
}

async function loadNotes(beatmapId) {
  try {
    const response = await fetch(`https://osu.ppy.sh/osu/${beatmapId}`, { signal: AbortSignal.timeout(20_000) });
    const text = response.ok ? await response.text() : "";
    return text.includes("[HitObjects]") ? countNotes(text) : null;
  } catch {
    return null;
  }
}

async function add(request, values) {
  for (const key of ["player", "map", "date", "accuracy"]) if (!values[key]) throw new Error(`--${key} is required.`);
  const beatmapId = Number(values.map);
  const accuracy = Number(values.accuracy);
  if (!Number.isSafeInteger(beatmapId) || beatmapId <= 0) throw new Error("--map takes a beatmap id.");
  if (!Number.isFinite(accuracy) || accuracy <= 0 || accuracy > 100) throw new Error("--accuracy takes a percent.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(values.date)) throw new Error("--date takes YYYY-MM-DD.");
  const client = values.client ?? "stable";
  const mods = (values.mods ?? "").toUpperCase().split(",").map((mod) => mod.trim()).filter(Boolean);
  const counts = values.counts ? parseCounts(values.counts) : null;

  let submission = null;
  if (values.submission) {
    const { entries } = await request("GET", `${ADMIN}/clear-submissions?status=all`);
    submission = entries.find((entry) => entry.id === Number(values.submission));
    if (!submission) throw new Error(`There is no submission ${values.submission}.`);
  }
  const videoUrl = values.video ?? submission?.videoUrl ?? "";
  const [{ account, entries }, notes] = await Promise.all([
    request("GET", `${MANUAL}?user=${encodeURIComponent(values.player)}`),
    loadNotes(beatmapId),
  ]);

  const { problems, warnings } = checkDraft({ accuracy, client, mods, counts, omitCounts: values["omit-counts"] }, notes);
  if (submission && submission.status !== "open") problems.push(`Submission ${submission.id} is already ${submission.status}.`);
  const same = entries.find((entry) => entry.state !== "rejected" && entry.entry.beatmapId === beatmapId
    && (entry.entry.playedAt.slice(0, 10) === values.date || (videoUrl && entry.entry.videoUrl === videoUrl)));
  if (same) problems.push(`This play looks entered already: ${same.submissionId}.`);
  if (submission?.userId && submission.userId !== account.userId) warnings.push(`Sent in by ${submission.username}, not by ${account.username}.`);

  console.log(`Player    ${account.username} (${account.userId})`);
  console.log(`Map       https://mania-tracker.com/maps?map=${beatmapId}`);
  console.log(`Play      ${values.date}, ${accuracy.toFixed(2)}%, ${client}, ${mods.join("") || "NoMod"}`);
  console.log(`Counts    ${counts ? `${Object.values(counts).join("/")}${values["omit-counts"] ? " (left out of the entry)" : ""}` : "none"}`);
  console.log(`Combo     ${values.combo ?? "none"}   Score ${values.score ?? "none"}`);
  console.log(`Video     ${videoUrl || "none"}`);
  for (const warning of warnings) console.log(`Note      ${warning}`);
  for (const problem of problems) console.log(`PROBLEM   ${problem}`);
  if (!values.yes) return console.log("\nNothing entered. Run it again with --yes to enter it.");
  if (problems.length && !values.force) throw new Error("Not entered: fix the problems above, or pass --force.");

  const before = new Set(entries.map((entry) => entry.submissionId));
  await request("POST", `${MANUAL}/${account.userId}`, {
    beatmap_id: beatmapId, played_at: values.date, accuracy, client, mods,
    judgements: values["omit-counts"] ? null : counts,
    max_combo: values.combo ?? null, total_score: values.score ?? null, video_url: videoUrl,
  });
  console.log("\nEntered, waiting for it to be rated...");
  let entered = null;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const current = await request("GET", `${MANUAL}?user=${account.userId}`);
    entered = current.entries.find((entry) => !before.has(entry.submissionId) && entry.entry.beatmapId === beatmapId) ?? null;
    if (entered && SETTLED.has(entered.state)) break;
    await new Promise((done) => setTimeout(done, 3000));
  }
  if (!entered) throw new Error("The entry did not show up; check `entries` before trying again.");
  console.log(describeEntry(entered));
  if (entered.state !== "accepted") {
    throw new Error(SETTLED.has(entered.state) ? "The entry was not accepted." : "Still being rated; check `entries` in a moment, then mark the submission with `done`.");
  }
  if (submission) {
    await request("POST", `${ADMIN}/clear-submissions/status`, { id: submission.id, status: "done" });
    console.log(`Submission ${submission.id} marked added.`);
  }
}

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: {
    help: { type: "boolean", short: "h" }, local: { type: "boolean" }, remote: { type: "string" }, "remote-dir": { type: "string" },
    status: { type: "string" }, submission: { type: "string" }, player: { type: "string" }, map: { type: "string" },
    date: { type: "string" }, accuracy: { type: "string" }, client: { type: "string" }, mods: { type: "string" },
    counts: { type: "string" }, "omit-counts": { type: "boolean" }, combo: { type: "string" }, score: { type: "string" },
    video: { type: "string" }, yes: { type: "boolean" }, force: { type: "boolean" },
  } });
  const [command, ...args] = positionals;
  if (values.help || !command) return console.log(USAGE);
  const request = await createClient(values);

  if (command === "list") {
    const { entries, open } = await request("GET", `${ADMIN}/clear-submissions?status=${encodeURIComponent(values.status ?? "open")}`);
    for (const entry of entries) {
      console.log(`${entry.id}  ${entry.status}  ${entry.createdAt.slice(0, 10)}  ${entry.username ? `${entry.username} (${entry.userId})` : "visitor"}  ${entry.videoUrl}`);
    }
    return console.log(`${entries.length} listed, ${open} waiting.`);
  }
  if (command === "entries") {
    if (!args[0]) throw new Error("Name a player.");
    const { account, entries } = await request("GET", `${MANUAL}?user=${encodeURIComponent(args[0])}`);
    console.log(`${account.username} (${account.userId}): ${entries.length} entered`);
    for (const entry of entries) console.log(describeEntry(entry));
    return;
  }
  if (command === "add") return add(request, values);
  if (command === "dismiss" || command === "reopen" || command === "done") {
    const id = Number(args[0]);
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error("Name a submission id from `list`.");
    const status = { dismiss: "dismissed", reopen: "open", done: "done" }[command];
    await request("POST", `${ADMIN}/clear-submissions/status`, { id, status });
    return console.log(`Submission ${id} is now ${status}.`);
  }
  if (command === "delete") {
    if (!args[0] || !args[1]) throw new Error("Name a player and an entry id from `entries`.");
    const { account, entries } = await request("GET", `${MANUAL}?user=${encodeURIComponent(args[0])}`);
    const entry = entries.find((candidate) => candidate.submissionId === args[1]);
    if (!entry) throw new Error(`${account.username} has no entry ${args[1]}.`);
    console.log(describeEntry(entry));
    if (!values.yes) return console.log("Nothing deleted. Run it again with --yes to delete it.");
    await request("POST", `${MANUAL}/${account.userId}/delete`, { submission_id: entry.submissionId });
    return console.log("Deleted.");
  }
  throw new Error(`Unknown command ${command}.\n\n${USAGE}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}

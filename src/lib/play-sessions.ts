import type { LivePlayerActivityDay } from "./live-backend";
import { formatDateTime } from "./intl-formatters";
import { getBeatmapKeyCount, getManiaJudgementCounts, getScoreDisplayValues, getScoreRate, getScoreTimeMs } from "./score";
import { buildActivityMapScore, type TrackedPlayViewer } from "./tracked-play-score";
import type { OsuScore } from "./types";

/** A break longer than this starts a new session, as Activity counts them
 *  (ACTIVITY_SESSION_GAP_MS in the backend). */
export const PLAY_SESSION_GAP_MS = 45 * 60_000;
/** Days the score feed keeps, for a backend that does not say how far back its list is whole. */
const FALLBACK_COMPLETE_MS = 14 * 24 * 60 * 60_000;
const FALLBACK_SOURCE_LIMIT = 100;

/**
 * One sitting. A `recent` session holds every play. An `activity` one is read
 * from the day's stored bests, one play per map and day, so it can list fewer
 * plays than were played.
 */
export interface PlaySession {
  /** The first play's time, which stays put while the session grows. */
  key: string;
  startMs: number;
  /** When the first play began. A play's time is when it ended, so this is
   *  `startMs` when that play's length is unknown, as it is from Activity. */
  beganMs: number;
  endMs: number;
  /** Newest first. */
  plays: OsuScore[];
  playCount: number;
  /** Plays per keymode; the null key is plays whose keymode is unknown. */
  keyCounts: Map<number | null, number>;
  source: "recent" | "activity";
  /** Older plays of this session may be missing from the list. */
  cut: boolean;
}

export interface PlaySessionStats {
  /** Null when some plays of the session are not listed. */
  notes: number | null;
  accuracy: number | null;
  bestPp: number | null;
}

/** How far back a recent list holds every play, when the backend did not say:
 *  the oldest import, since a page of them may be cut, or a full page of osu! plays. */
export function fallbackCompleteSince(official: OsuScore[], imports: OsuScore[], now = Date.now()): number {
  const oldest = (scores: OsuScore[]) => Math.min(...scores.map(getScoreTimeMs).filter((ms) => ms > 0));
  return Math.max(
    now - FALLBACK_COMPLETE_MS,
    ...(imports.length > 0 ? [oldest(imports)] : []),
    ...(official.length >= FALLBACK_SOURCE_LIMIT ? [oldest(official)] : []),
  );
}

function countKeys(plays: OsuScore[]): Map<number | null, number> {
  const counts = new Map<number | null, number>();
  for (const play of plays) {
    const keys = getBeatmapKeyCount(play.beatmap) ?? null;
    counts.set(keys, (counts.get(keys) ?? 0) + 1);
  }
  return counts;
}

/** How long a play took, or 0 when unknown. */
function playLengthMs(score: OsuScore): number {
  const taken = score.started_at ? getScoreTimeMs(score) - Date.parse(score.started_at) : 0;
  if (taken > 0) return taken;
  // A failed play stopped somewhere before the map's end.
  const seconds = score.passed === false ? 0 : score.beatmap?.total_length ?? 0;
  return seconds > 0 ? (seconds * 1000) / getScoreRate(score.mods) : 0;
}

/** The recent list cut into sessions, newest first. */
export function buildRecentSessions(scores: OsuScore[], completeSince: number): PlaySession[] {
  const dated = scores
    .map((score) => ({ score, at: getScoreTimeMs(score) }))
    .filter(({ at }) => at > 0)
    .sort((left, right) => right.at - left.at);
  const groups: Array<typeof dated> = [];
  for (const entry of dated) {
    const group = groups[groups.length - 1];
    if (group && group[group.length - 1].at - entry.at <= PLAY_SESSION_GAP_MS) group.push(entry);
    else groups.push([entry]);
  }
  return groups.map((group) => {
    const plays = group.map(({ score }) => score);
    const startMs = group[group.length - 1].at;
    return {
      key: String(startMs),
      startMs,
      beganMs: startMs - playLengthMs(plays[plays.length - 1]),
      endMs: group[0].at,
      plays,
      playCount: plays.length,
      keyCounts: countKeys(plays),
      source: "recent",
      cut: startMs - PLAY_SESSION_GAP_MS <= completeSince,
    };
  });
}

/** An Activity day's sessions, newest first, with the day's stored plays in the session they were set in. */
export function buildActivitySessions(day: LivePlayerActivityDay, viewer: TrackedPlayViewer): PlaySession[] {
  const sessions = new Map<number, PlaySession>();
  for (const segment of day.timeline) {
    const startMs = Date.parse(segment.startAt);
    const endMs = Date.parse(segment.endAt);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) continue;
    const session = sessions.get(segment.sessionIndex);
    if (!session) {
      sessions.set(segment.sessionIndex, {
        key: String(startMs), startMs, beganMs: startMs, endMs, plays: [], playCount: segment.playCount,
        keyCounts: new Map([[segment.keyCount, segment.playCount]]), source: "activity", cut: false,
      });
      continue;
    }
    session.startMs = Math.min(session.startMs, startMs);
    session.beganMs = session.startMs;
    session.endMs = Math.max(session.endMs, endMs);
    session.key = String(session.startMs);
    session.playCount += segment.playCount;
    session.keyCounts.set(segment.keyCount, (session.keyCounts.get(segment.keyCount) ?? 0) + segment.playCount);
  }
  const list = [...sessions.values()].sort((left, right) => right.startMs - left.startMs);
  for (const map of day.maps) {
    const score = buildActivityMapScore(map, viewer);
    const at = score ? getScoreTimeMs(score) : 0;
    const session = at > 0 ? list.find((entry) => at >= entry.startMs && at <= entry.endMs) : undefined;
    if (!score || !session) continue;
    session.plays.push(map.coverUrl
      ? { ...score, beatmapset: { ...score.beatmapset, covers: { ...score.beatmapset?.covers, list: map.coverUrl } } } as OsuScore
      : score);
  }
  for (const session of list) session.plays.sort((left, right) => getScoreTimeMs(right) - getScoreTimeMs(left));
  return list;
}

/**
 * The sessions the recent list can show in full. The newest one always shows,
 * even when a long sitting runs past the end of the list; the older ones cut
 * by it are left to Activity, which knows their real play counts.
 */
export function wholeRecentSessions(sessions: PlaySession[]): PlaySession[] {
  const whole = sessions.filter((session) => !session.cut);
  return whole.length > 0 ? whole : sessions.slice(0, 1);
}

/** Recent sessions followed by the Activity ones that ended before them. Activity
 *  splits a day at midnight, so halves within one break of each other are joined. */
export function joinSessions(recent: PlaySession[], activity: PlaySession[]): PlaySession[] {
  const oldest = recent.length > 0 ? recent[recent.length - 1].startMs : Number.POSITIVE_INFINITY;
  const joined: PlaySession[] = [];
  for (const session of [...activity].sort((left, right) => right.startMs - left.startMs)) {
    if (session.endMs >= oldest) continue;
    const later = joined[joined.length - 1];
    if (!later || later.startMs - session.endMs > PLAY_SESSION_GAP_MS) {
      joined.push(session);
      continue;
    }
    const keyCounts = new Map(later.keyCounts);
    for (const [keys, count] of session.keyCounts) keyCounts.set(keys, (keyCounts.get(keys) ?? 0) + count);
    joined[joined.length - 1] = {
      ...later,
      key: session.key,
      startMs: session.startMs,
      beganMs: session.beganMs,
      plays: [...later.plays, ...session.plays],
      playCount: later.playCount + session.playCount,
      keyCounts,
    };
  }
  return [...recent, ...joined];
}

/** One keymode's part of a session, or null when it has none. */
export function sessionForKey(session: PlaySession, keyCount: number | null): PlaySession | null {
  if (keyCount == null) return session;
  const playCount = session.keyCounts.get(keyCount) ?? 0;
  if (playCount === 0) return null;
  return { ...session, playCount, plays: session.plays.filter((play) => getBeatmapKeyCount(play.beatmap) === keyCount) };
}

export function getSessionStats(session: PlaySession): PlaySessionStats {
  const whole = !session.cut && session.plays.length === session.playCount;
  // An Etterna play's accuracy is Wife3, which does not average with osu!'s.
  const accuracies = session.plays
    .filter((play) => play.passed !== false && play.companella?.client !== "etterna")
    .map((play) => getScoreDisplayValues(play).accuracy)
    .filter((accuracy) => accuracy > 0);
  const pps = session.plays.flatMap((play) => (play.pp != null && play.pp > 0 ? [play.pp] : []));
  const notes = whole
    ? session.plays.reduce((sum, play) => sum + getManiaJudgementCounts(play.statistics)
      .reduce((hits, judgement) => (judgement.label === "Miss" ? hits : hits + judgement.value), 0), 0)
    : 0;
  return {
    notes: notes > 0 ? notes : null,
    accuracy: whole && accuracies.length > 0 ? accuracies.reduce((sum, value) => sum + value, 0) / accuracies.length : null,
    bestPp: !session.cut && pps.length > 0 ? Math.max(...pps) : null,
  };
}

/** A line of the closed list: one session, or a day's single plays in a row, which share one. */
export interface SessionLine {
  key: string;
  sessions: PlaySession[];
}

export function groupSessionLines(sessions: PlaySession[], timeZone: string): SessionLine[] {
  const lines: SessionLine[] = [];
  sessions.forEach((session, index) => {
    const line = lines[lines.length - 1];
    const previous = line?.sessions[line.sessions.length - 1];
    // The newest session is the open one, so it never shares its line.
    if (index > 1 && previous && previous.playCount === 1 && session.playCount === 1
      && sessionDayKey(previous.startMs, timeZone) === sessionDayKey(session.startMs, timeZone)) {
      line.sessions.push(session);
      return;
    }
    lines.push({ key: session.key, sessions: [session] });
  });
  return lines;
}

/** YYYY-MM-DD in a timezone, the form of Activity's day keys. */
export function sessionDayKey(ms: number, timeZone: string): string {
  // locale-ok: en-CA only for its YYYY-MM-DD form, never shown
  return formatDateTime(new Date(ms), "en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
}

export function sessionIsOnDay(session: PlaySession, day: string, timeZone: string): boolean {
  return sessionDayKey(session.startMs, timeZone) <= day && sessionDayKey(session.endMs, timeZone) >= day;
}

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fetchLivePlayerActivityDayDirect, fetchLivePlayerActivityDirect, isLiveBackendConfigured, LiveBackendRequestError, type LivePlayerActivitySnapshot } from "../../lib/live-backend";
import {
  buildActivitySessions, buildRecentSessions, joinSessions, sessionDayKey, sessionForKey, sessionIsOnDay, wholeRecentSessions,
  type PlaySession,
} from "../../lib/play-sessions";
import type { TrackedPlayViewer } from "../../lib/tracked-play-score";
import type { OsuScore } from "../../lib/types";

/** Activity days one press of Show more reads. */
const OLDER_DAY_BATCH = 5;
/** Batches one press reads on for, while a keymode filter finds nothing in them. */
const OLDER_BATCHES_PER_PRESS = 4;
/** The country Activity asks by: the backend resolves the player's own. */
const ACTIVITY_SCOPE = "GLOBAL";
/** The list stops at the start of the month, but never holds fewer sessions than this while older ones exist. */
const MIN_SESSIONS = 3;

export interface RecentSessionsView {
  /** Newest first, narrowed to the picked day and keymode. */
  sessions: PlaySession[];
  /** Plays per keymode in every listed session, whatever the filter. */
  keyCounts: Map<number, number>;
  timeZone: string;
  day: string | null;
  pickDay: (day: string | null) => void;
  /** A picked day's older plays are on their way. */
  loadingDay: boolean;
  /** Plays per day, from the years read so far. */
  dayCounts: Map<string, number>;
  loadYear: (year: number) => void;
  /** Whether a year's days are known. Until then `dayCounts` only has the
   *  recent list's few days, which would read as all there is. */
  yearState: (year: number) => "ready" | "loading" | "failed";
  canLoadOlder: boolean;
  loadingOlder: boolean;
  failed: boolean;
  loadOlder: () => void;
}

/**
 * The Recent tab's plays as sessions. The recent list answers for as far back
 * as it is whole; days before that come from Activity, one read per day, and
 * only once somebody asks for them. The list ends at the start of the month,
 * and so does the date button.
 */
export function useRecentSessions({ viewer, scores, completeSince, timeZone: listTimeZone, keyCount }: {
  viewer: TrackedPlayViewer | null;
  scores: OsuScore[];
  completeSince: number;
  timeZone: string;
  keyCount: number | null;
}): RecentSessionsView {
  const userId = viewer?.id ?? null;
  const [snapshots, setSnapshots] = useState<Map<number, LivePlayerActivitySnapshot>>(new Map());
  const [details, setDetails] = useState<Map<string, PlaySession[]>>(new Map());
  const [day, setDay] = useState<string | null>(null);
  const [loadingDay, setLoadingDay] = useState(false);
  const [failedYears, setFailedYears] = useState<Set<number>>(new Set());
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [olderDone, setOlderDone] = useState(false);
  const [failed, setFailed] = useState(false);
  // Reads the async code below needs as they are now, not as they were when it started.
  const live = useRef({ userId, snapshots, details, sessionCount: 0 });
  live.current = { ...live.current, userId, snapshots, details };

  const yearReads = useRef(new Map<number, Promise<LivePlayerActivitySnapshot>>());
  const dayReads = useRef(new Map<string, Promise<void>>());

  useEffect(() => {
    setSnapshots(new Map());
    setDetails(new Map());
    setDay(null);
    setOlderDone(false);
    setFailed(false);
    setLoadingDay(false);
    setFailedYears(new Set());
    setLoadingOlder(false);
    yearReads.current.clear();
    dayReads.current = new Map();
  }, [userId]);

  const timeZone = [...snapshots.values()][0]?.timezone ?? listTimeZone;
  const allRecent = useMemo(() => buildRecentSessions(scores, completeSince), [scores, completeSince]);
  // Without an Activity history to take over, the list's own plays are all there is.
  const recent = useMemo(
    () => (olderDone && details.size === 0 ? allRecent : wholeRecentSessions(allRecent)),
    [allRecent, details.size, olderDone],
  );
  const oldestRecentDay = recent.length > 0 ? sessionDayKey(recent[recent.length - 1].startMs, timeZone) : null;
  const monthStart = `${sessionDayKey(Date.now(), timeZone).slice(0, 7)}-01`;

  const readYear = useCallback(async (year: number): Promise<LivePlayerActivitySnapshot> => {
    const known = live.current.snapshots.get(year);
    if (known) return known;
    // One read a year, however many of the button, the calendar and Show more ask.
    const pending = yearReads.current.get(year);
    if (pending) return pending;
    const read = fetchLivePlayerActivityDirect(userId!, ACTIVITY_SCOPE, year, { counts: true });
    yearReads.current.set(year, read);
    try {
      const snapshot = await read;
      if (live.current.userId === userId) {
        live.current.snapshots = new Map(live.current.snapshots).set(year, snapshot);
        setSnapshots(live.current.snapshots);
      }
      return snapshot;
    } finally {
      if (yearReads.current.get(year) === read) yearReads.current.delete(year);
    }
  }, [userId]);

  /** Reads the days not known yet. Each lands as it arrives, so one heavy day holds up only the days behind it. */
  const readDays = useCallback(async (days: string[]) => {
    const reads = dayReads.current;
    await Promise.all(days.filter((key) => !live.current.details.has(key)).map((key) => {
      const pending = reads.get(key);
      if (pending) return pending;
      const read = fetchLivePlayerActivityDayDirect(userId!, ACTIVITY_SCOPE, key, { analyze: false })
        .then((day) => buildActivitySessions(day, viewer!), (error: unknown): PlaySession[] => {
          if (error instanceof LiveBackendRequestError && error.status === 404) return [];
          throw error;
        })
        .then((found) => {
          if (live.current.userId !== userId) return;
          live.current.details = new Map(live.current.details).set(key, found);
          setDetails(live.current.details);
        })
        .finally(() => { if (reads.get(key) === read) reads.delete(key); });
      reads.set(key, read);
      return read;
    }));
  }, [userId, viewer]);

  const loadOlder = useCallback(async () => {
    if (userId == null || loadingOlder || !isLiveBackendConfigured()) return;
    setLoadingOlder(true);
    setFailed(false);
    try {
      for (let round = 0; round < OLDER_BATCHES_PER_PRESS; round += 1) {
        let year = Number((oldestRecentDay ?? sessionDayKey(Date.now(), timeZone)).slice(0, 4));
        const batch: string[] = [];
        const sessionCounts = new Map<string, number>();
        let exhausted = false;
        // The day the recent list hands over mostly holds sessions already counted.
        const sessionsAfter = (days: string[]) => days.reduce(
          (sum, date) => sum + (date === oldestRecentDay ? 0 : Math.max(1, sessionCounts.get(date) ?? 1)), live.current.sessionCount);
        for (;;) {
          const snapshot = await readYear(year);
          const unread = snapshot.days
            .filter((entry) => entry.scoreCount > 0 && (oldestRecentDay == null || entry.date <= oldestRecentDay) && !live.current.details.has(entry.date));
          for (const entry of unread) sessionCounts.set(entry.date, entry.sessionCount);
          batch.push(...unread.map((entry) => entry.date).sort((left, right) => right.localeCompare(left)));
          const earlier = snapshot.availableYears.filter((value) => value < year);
          exhausted = earlier.length === 0;
          // Earlier years only matter while the list is short of its few sessions.
          if (exhausted || batch.length >= OLDER_DAY_BATCH || sessionsAfter(batch) >= MIN_SESSIONS) break;
          year = Math.max(...earlier);
        }
        if (live.current.userId !== userId) return;
        // This month's days, then only as many earlier ones as the list is short of.
        const wanted: string[] = [];
        for (const date of batch) {
          if (date >= monthStart || sessionsAfter(wanted) < MIN_SESSIONS) wanted.push(date);
        }
        const days = wanted.slice(0, OLDER_DAY_BATCH);
        await readDays(days);
        if (live.current.userId !== userId) return;
        if (exhausted && batch.length <= OLDER_DAY_BATCH && wanted.length === batch.length) {
          setOlderDone(true);
          break;
        }
        if (days.length === 0) break;
        if (keyCount == null || days.some((key) => live.current.details.get(key)?.some((session) => session.keyCounts.has(keyCount)))) break;
      }
    } catch {
      if (live.current.userId === userId) setFailed(true);
    } finally {
      if (live.current.userId === userId) setLoadingOlder(false);
    }
  }, [keyCount, loadingOlder, monthStart, oldestRecentDay, readDays, readYear, timeZone, userId]);

  const loadYear = useCallback((year: number) => {
    if (userId == null || live.current.snapshots.has(year) || !isLiveBackendConfigured()) return;
    const setFailedYear = (failedNow: boolean) => {
      if (live.current.userId !== userId) return;
      setFailedYears((current) => {
        if (current.has(year) === failedNow) return current;
        const next = new Set(current);
        if (failedNow) next.add(year);
        else next.delete(year);
        return next;
      });
    };
    setFailedYear(false);
    readYear(year).catch(() => setFailedYear(true));
  }, [readYear, userId]);

  const yearState = useCallback((year: number) => {
    if (snapshots.has(year) || !isLiveBackendConfigured()) return "ready" as const;
    return failedYears.has(year) ? "failed" as const : "loading" as const;
  }, [failedYears, snapshots]);

  const latestDay = useRef<string | null>(null);
  const pickDay = useCallback((next: string | null) => {
    latestDay.current = next;
    setDay(next);
    setFailed(false);
    setLoadingDay(false);
    // The recent list holds every play of a later day.
    if (next == null || userId == null || (oldestRecentDay != null && next > oldestRecentDay)) return;
    if (live.current.details.has(next) || !isLiveBackendConfigured()) return;
    setLoadingDay(true);
    readDays([next])
      .catch(() => { if (latestDay.current === next && live.current.userId === userId) setFailed(true); })
      .finally(() => { if (latestDay.current === next && live.current.userId === userId) setLoadingDay(false); });
  }, [oldestRecentDay, readDays, userId]);

  /* A picked day may lie far behind the days Show more has reached. Without a
     day picked, only the unbroken run of days read so far is listed, so the
     list never skips over days it has not read. */
  const listedDays = useMemo(() => {
    if (day != null) return [...details.keys()];
    const listed: string[] = [];
    let year: number | undefined = Number((oldestRecentDay ?? sessionDayKey(Date.now(), timeZone)).slice(0, 4));
    while (year != null) {
      const snapshot = snapshots.get(year);
      if (!snapshot) break;
      const played = snapshot.days
        .filter((entry) => entry.scoreCount > 0 && (oldestRecentDay == null || entry.date <= oldestRecentDay))
        .map((entry) => entry.date)
        .sort((left, right) => right.localeCompare(left));
      const gap = played.findIndex((date) => !details.has(date));
      listed.push(...(gap < 0 ? played : played.slice(0, gap)));
      if (gap >= 0) break;
      const current: number = year;
      const earlier = snapshot.availableYears.filter((value) => value < current);
      year = earlier.length > 0 ? Math.max(...earlier) : undefined;
    }
    return listed;
  }, [day, details, oldestRecentDay, snapshots, timeZone]);

  const everySession = useMemo(
    () => joinSessions(recent, listedDays.flatMap((date) => details.get(date) ?? [])),
    [details, listedDays, recent],
  );
  live.current.sessionCount = everySession.length;
  /* Without a day picked the list is this month's sessions. Early in a month
     that can be next to nothing, so the newest few stay whatever their month. */
  const listedSessions = useMemo(() => (day != null ? everySession : everySession
    .filter((session, index) => index < MIN_SESSIONS || sessionDayKey(session.endMs, timeZone) >= monthStart)),
  [day, everySession, monthStart, timeZone]);
  /** Every day of this month the recent list does not hold has been read. */
  const monthRead = useMemo(() => {
    if (oldestRecentDay != null && oldestRecentDay < monthStart) return true;
    const snapshot = snapshots.get(Number(monthStart.slice(0, 4)));
    return snapshot != null && snapshot.days.every((entry) => entry.scoreCount === 0 || entry.date < monthStart
      || (oldestRecentDay != null && entry.date > oldestRecentDay) || details.has(entry.date));
  }, [details, monthStart, oldestRecentDay, snapshots]);
  const sessions = useMemo(() => listedSessions
    .filter((session) => day == null || sessionIsOnDay(session, day, timeZone))
    .flatMap((session) => sessionForKey(session, keyCount) ?? []), [day, keyCount, listedSessions, timeZone]);
  const keyCounts = useMemo(() => {
    const counts = new Map<number, number>();
    for (const session of listedSessions) {
      for (const [keys, count] of session.keyCounts) if (keys != null) counts.set(keys, (counts.get(keys) ?? 0) + count);
    }
    return counts;
  }, [listedSessions]);

  const dayCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const score of recent.flatMap((session) => session.plays)) {
      const key = sessionDayKey(new Date(score.ended_at ?? score.created_at ?? "").getTime(), timeZone);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    for (const snapshot of snapshots.values()) {
      for (const entry of snapshot.days) counts.set(entry.date, Math.max(entry.scoreCount, counts.get(entry.date) ?? 0));
    }
    return counts;
  }, [recent, snapshots, timeZone]);

  return {
    sessions, keyCounts, timeZone, day, pickDay, loadingDay, dayCounts, loadYear, yearState,
    canLoadOlder: day == null && !olderDone && isLiveBackendConfigured() && !(monthRead && everySession.length >= MIN_SESSIONS), loadingOlder, failed, loadOlder,
  };
}

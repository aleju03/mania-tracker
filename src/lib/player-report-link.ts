import { parseReplayScoreInput } from "./replay-score-input";

const IMPORT_ID = /^[A-Za-z0-9_-]{8,64}$/;

/** The play a pasted link opens: an osu! score id or an import id, with the keymode when the link has one. */
export interface LinkedPlay {
  scoreId?: number;
  importId?: string;
  keyCount?: number;
}

/** Whether the search box holds a link rather than words to look for. */
export function looksLikeLink(text: string): boolean {
  return /^https?:\/\/|^[^\s/]+\.[a-z]+\/|^\/?(player|replay|scores)[/?]/i.test(text.trim());
}

/** Reads every link the site makes for a play (score card, skills page, replay), and osu!'s own score links. */
export function parsePlayLink(text: string): LinkedPlay | null {
  const link = text.trim();
  const at = link.indexOf("?");
  const params = new URLSearchParams(at < 0 ? "" : link.slice(at + 1).split("#")[0]);
  const named = /^(\d{1,2})k(?:-(\d+))?/i.exec(params.get("play") ?? "");
  const keys = Number(named?.[1] ?? params.get("keys"));
  const keyCount = Number.isInteger(keys) && keys > 0 && keys <= 18 ? { keyCount: keys } : {};
  // A replay link can carry both; the viewer opens the score then, and so does this.
  const score = Number(params.get("scoreId") ?? named?.[2] ?? params.get("score"));
  if (Number.isSafeInteger(score) && score > 0) return { scoreId: score, ...keyCount };
  const importId = params.get("import") ?? params.get("importId");
  if (importId && IMPORT_ID.test(importId)) return { importId, ...keyCount };
  const osuScore = parseReplayScoreInput(link);
  return osuScore ? { scoreId: osuScore } : null;
}

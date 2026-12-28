/* A dan pick on /maps: whole levels, not always next to each other. It travels
   as its lowest and highest level plus the levels left out in between, so a
   plain range keeps the URL it always had. */

export interface DanSelection {
  danMin: number | null;
  danMax: number | null;
  danSkip: number[];
}

/** The levels a pick covers, ascending. */
export function danLevels({ danMin, danMax, danSkip }: DanSelection): number[] {
  if (danMin == null || danMax == null) return [];
  const levels: number[] = [];
  for (let level = danMin; level <= danMax; level += 1) if (!danSkip.includes(level)) levels.push(level);
  return levels;
}

export function danSelectionOf(levels: Iterable<number>): DanSelection {
  const picked = [...new Set(levels)].sort((a, b) => a - b);
  if (picked.length === 0) return { danMin: null, danMax: null, danSkip: [] };
  const [danMin, danMax] = [picked[0], picked[picked.length - 1]];
  const danSkip: number[] = [];
  for (let level = danMin + 1; level < danMax; level += 1) if (!picked.includes(level)) danSkip.push(level);
  return { danMin, danMax, danSkip };
}

/** Neighbouring levels joined into [first, last] runs. */
export function danRuns(levels: number[]): Array<[number, number]> {
  const runs: Array<[number, number]> = [];
  for (const level of levels) {
    const last = runs[runs.length - 1];
    if (last && last[1] === level - 1) last[1] = level;
    else runs.push([level, level]);
  }
  return runs;
}

/** Skipped levels from a URL: whole numbers strictly between the bounds, ascending. */
export function parseDanSkip(raw: unknown, danMin: number | null, danMax: number | null): number[] {
  if (raw == null || danMin == null || danMax == null) return [];
  const levels = String(raw).split(",").filter((part) => part.trim() !== "").map(Number);
  return [...new Set(levels)].filter((level) => Number.isInteger(level) && level > danMin && level < danMax).sort((a, b) => a - b);
}

import type { ManiaBeatmap } from "./beatmap-parser";
import { classifyChartFused, type ChartClassification, type ClassifyChartInput, type CompanellaClassifyOptions } from "#dan/chart-classifier";
import { loadMinaCalc } from "#dan/calc/minacalc";
import { loadCalc } from "#dan/calc/runtime";

/** The full classification, run in the page: the marathon correction's MSD, the
 * Companella fusion and its floor by the rates just below. */
export async function classifyChartWithCompanella(
  map: ManiaBeatmap,
  osuText: string,
  input: ClassifyChartInput = {},
  options: CompanellaClassifyOptions = {},
): Promise<ChartClassification> {
  // Without MinaCalc the verdict comes back unrefined (companellaPending).
  await Promise.all([loadCalc(), map.keyCount === 4 ? loadMinaCalc().catch(() => {}) : null]);
  return classifyChartFused(map, osuText, input, options);
}

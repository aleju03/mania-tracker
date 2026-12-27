import { ChevronLeft } from "lucide-react";
import { useState } from "react";

import type { BanhammerChart, BanhammerChartEntry } from "../../../lib/banhammer";
import { DAN_DISPLAY_OFFSET } from "../../../lib/dan-images";
import { formatTimeAgo } from "../../../lib/format";
import { CountryFlag } from "../../ui/CountryFlag";

const SHOWN = 100;

const show = (value: number, source: BanhammerChart["source"]) => (source === "import" ? value + DAN_DISPLAY_OFFSET : value).toFixed(1);

function Cover({ setId, className }: { setId: number | null; className: string }) {
  return (
    <div className={`flex-shrink-0 overflow-hidden bg-osu-b3/40 ${className}`}>
      {setId ? <img src={`https://assets.ppy.sh/beatmaps/${setId}/covers/list@2x.jpg`} alt="" loading="lazy" className="h-full w-full object-cover" /> : null}
    </div>
  );
}

/* The charts the waiting plays are on, the ones the most players were flagged
   on first. A row opens the chart and its players. */
export function ChartList({ charts, onOpen }: { charts: BanhammerChart[]; onOpen: (chart: BanhammerChart) => void }) {
  const [showAll, setShowAll] = useState(false);
  if (charts.length === 0) return <p className="py-16 text-center text-[14px] text-osu-f1">Nothing to review.</p>;
  const shown = showAll ? charts : charts.slice(0, SHOWN);
  return (
    <div className="mx-auto w-full max-w-[1000px] px-4 py-2 sm:px-5">
      {shown.map((chart, index) => {
        const players = chart.entries.length;
        return (
          <button
            key={chart.chart}
            type="button"
            onClick={() => onOpen(chart)}
            className={`flex w-full cursor-pointer items-center gap-3 py-3 text-left hover:bg-white/[0.03] ${index > 0 ? "border-t border-white/[0.07]" : ""}`}
          >
            <Cover setId={chart.beatmapsetId} className="h-11 w-11 rounded-lg" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-[16px] font-semibold text-white">{chart.title ?? "Unknown map"}</div>
              <div className="truncate text-[13px] text-osu-c2">
                {chart.keyCount}K, {players === 1 ? "1 player" : <span className="text-osu-pink-light">{players} players</span>}
                {chart.plays > players ? `, ${chart.plays} plays` : ""}{chart.version ? `, ${chart.version}` : ""}
              </div>
            </div>
            <div className="flex-shrink-0 text-right tabular-nums">
              <div className="text-[22px] font-extrabold leading-none text-white">{show(chart.value, chart.source)}</div>
              <div className="mt-1 text-[12px] text-osu-l2">highest</div>
            </div>
          </button>
        );
      })}
      {!showAll && charts.length > SHOWN ? (
        <button type="button" onClick={() => setShowAll(true)} className="w-full cursor-pointer border-t border-white/[0.07] py-3 text-[13px] font-semibold text-osu-l2 hover:text-white">
          Show all {charts.length}
        </button>
      ) : null}
    </div>
  );
}

/* One chart: every player flagged on it. A row opens that player (CaseView). */
export function ChartView({ chart, onList, onOpenPlayer }: {
  chart: BanhammerChart;
  onList: () => void;
  onOpenPlayer: (entry: BanhammerChartEntry) => void;
}) {
  return (
    <div className="flex flex-1 flex-col">
      <div className="relative overflow-hidden">
        {chart.beatmapsetId ? (
          <img src={`https://assets.ppy.sh/beatmaps/${chart.beatmapsetId}/covers/cover@2x.jpg`} alt="" className="absolute inset-0 h-full w-full object-cover opacity-40" />
        ) : null}
        <div className="absolute inset-x-0 -bottom-px top-0 bg-gradient-to-b from-osu-b6/40 to-osu-b5" />
        <div className="relative mx-auto max-w-[1000px] px-4 pb-4 pt-3 sm:px-5 sm:pt-4">
          <button type="button" onClick={onList} className="-ml-1.5 mb-2 inline-flex cursor-pointer items-center gap-0.5 py-1.5 pr-2 text-[13px] font-semibold text-osu-c2 hover:text-white">
            <ChevronLeft size={16} />
            Charts
          </button>
          {chart.beatmapId ? (
            <a href={`/maps?map=${chart.beatmapId}`} target="_blank" rel="noreferrer" className="block text-[21px] font-bold leading-tight text-white hover:underline">
              {chart.title ?? "Unknown map"}
            </a>
          ) : <div className="text-[21px] font-bold leading-tight text-white">{chart.title ?? "Unknown map"}</div>}
          <div className="mt-1 text-[14px] text-osu-c2">{chart.keyCount}K{chart.version ? `, ${chart.version}` : ""}</div>
        </div>
      </div>
      <div className="mx-auto w-full max-w-[1000px] px-4 pb-6 sm:px-5">
        {chart.entries.map((entry, index) => {
          const isImport = entry.source === "import";
          const side = entry.side === "ln" ? " LN" : entry.side === "rc" ? " rice" : "";
          const plays = isImport
            ? (entry.plays === 1 ? "1 import" : `${entry.plays} imports`)
            : (entry.plays === 1 ? "1 osu! play" : `${entry.plays} osu! plays`);
          return (
            <button
              key={`${entry.userId}:${entry.source}:${entry.side}`}
              type="button"
              onClick={() => onOpenPlayer(entry)}
              className={`flex w-full cursor-pointer items-center gap-3 py-3 text-left hover:bg-white/[0.03] ${index > 0 ? "border-t border-white/[0.07]" : ""}`}
            >
              {entry.avatarUrl
                ? <img src={entry.avatarUrl} alt="" loading="lazy" className="h-11 w-11 flex-shrink-0 rounded-full object-cover" />
                : <span className="h-11 w-11 flex-shrink-0 rounded-full bg-osu-b4" />}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate text-[16px] font-semibold text-white">{entry.username}</span>
                  {entry.countryCode ? <CountryFlag code={entry.countryCode} size="xs" decorative /> : null}
                </div>
                <div className="truncate text-[13px] text-osu-c2">
                  {entry.keyCount}K{side}, {plays}, {formatTimeAgo(entry.flaggedAt)}
                </div>
              </div>
              <div className="flex-shrink-0 text-right tabular-nums">
                <div className="text-[22px] font-extrabold leading-none text-white">{show(entry.value, entry.source)}</div>
                <div className="mt-1 text-[12px] text-osu-l2">{isImport ? "their dan" : "best before"} {show(entry.level, entry.source)}</div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

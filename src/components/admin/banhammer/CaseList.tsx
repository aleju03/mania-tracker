import type { BanhammerCase } from "../../../lib/banhammer";
import { DAN_DISPLAY_OFFSET } from "../../../lib/dan-images";
import { formatTimeAgo } from "../../../lib/format";
import { CountryFlag } from "../../ui/CountryFlag";

/* Every waiting case on one screen, in the order the page picked. A row opens
   the player's own view (CaseView). */
export function CaseList({ cases, idOf, onOpen }: {
  cases: BanhammerCase[];
  idOf: (entry: BanhammerCase) => string;
  onOpen: (entry: BanhammerCase) => void;
}) {
  if (cases.length === 0) return <p className="py-16 text-center text-[14px] text-osu-f1">Nothing to review.</p>;
  return (
    <div className="mx-auto w-full max-w-[1000px] px-4 py-2 sm:px-5">
      {cases.map((entry, index) => {
        const isImport = entry.source === "import";
        const show = (value: number) => (isImport ? value + DAN_DISPLAY_OFFSET : value).toFixed(1);
        const side = entry.side === "ln" ? " LN" : entry.side === "rc" ? " rice" : "";
        // What the plays add to the dan their profile shows now.
        const lift = entry.lift != null && entry.lift >= 0.1 ? entry.lift : null;
        const plays = isImport
          ? (entry.plays === 1 ? "1 import" : `${entry.plays} imports`)
          : (entry.plays === 1 ? "1 osu! play" : `${entry.plays} osu! plays`);
        return (
          <button
            key={idOf(entry)}
            type="button"
            onClick={() => onOpen(entry)}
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
                {entry.keyCount}K{side}, {plays}, {lift != null ? <span className="text-osu-pink-light">+{lift.toFixed(1)} on profile, </span> : null}{formatTimeAgo(entry.flaggedAt)}
              </div>
            </div>
            <div className="flex-shrink-0 text-right tabular-nums">
              <div className="text-[22px] font-extrabold leading-none text-white">{entry.valueLabel ?? show(entry.value)}</div>
              <div className="mt-1 text-[12px] text-osu-l2">{isImport ? "their level" : "best before"} {entry.levelLabel ?? show(entry.level)}</div>
            </div>
          </button>
        );
      })}
    </div>
  );
}

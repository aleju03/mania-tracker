import { Trash2 } from "lucide-react";
import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";

import { useLocale } from "../../lib/locale-context";
import type { MyImportUpload } from "../../lib/my-data";
import { CoverStack } from "./CoverStack";
import { coverThumb } from "./MeScoreRow";

const DAY_MS = 24 * 60 * 60 * 1000;

/** When it was sent, in the viewer's own time: "Today, 8:24 PM", "Dec 20, 10:32 PM", with the year once it is another one. */
export function uploadLabel(upload: Pick<MyImportUpload, "startedAt">, locale: string, now = new Date()): string {
  const at = new Date(upload.startedAt);
  const time = at.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" });
  const midnight = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const days = Math.round((midnight(now) - midnight(at)) / DAY_MS);
  if (days === 0 || days === 1) {
    const day = new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(-days, "day");
    return `${day.charAt(0).toLocaleUpperCase(locale)}${day.slice(1)}, ${time}`;
  }
  const date = at.toLocaleDateString(locale, { month: "short", day: "numeric", ...(at.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }) });
  return `${date}, ${time}`;
}

/** The viewer's imports by upload, one row each: open one to see its plays, or remove it whole. */
export function ImportUploads({ uploads, onOpen, onRemove }: {
  uploads: MyImportUpload[];
  onOpen: (upload: MyImportUpload) => void;
  onRemove: (upload: MyImportUpload) => void;
}) {
  const { t } = useLingui();
  const locale = useLocale();
  return (
    <div className="space-y-1.5">
      {uploads.map((upload) => {
        const label = uploadLabel(upload, locale);
        const lazer = upload.lazer.toLocaleString("en-US");
        const stable = (upload.plays - upload.lazer).toLocaleString("en-US");
        return (
          <div key={upload.id} className="flex items-center gap-2 rounded-xl border border-transparent bg-osu-b4/55 px-2 py-2 transition-colors hover:border-osu-b3/30 hover:bg-osu-b4 sm:gap-3 sm:px-3">
            {/* The remove control sits outside the button: one button cannot nest in another. */}
            <button type="button" onClick={() => onOpen(upload)} title={t`See its plays`} className="flex min-w-0 flex-1 items-center gap-2 text-left cursor-pointer sm:gap-3">
              <CoverStack covers={upload.covers.map(coverThumb).filter((cover): cover is string => cover != null)} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-semibold text-white sm:text-sm">{label}</span>
                <span className="mt-0.5 block truncate text-[11px] tabular-nums text-osu-f1 sm:text-[12px]">
                  {upload.lazer === 0 ? t`${stable} stable` : upload.lazer === upload.plays ? t`${lazer} lazer` : t`${lazer} lazer, ${stable} stable`}
                </span>
              </span>
              <span className="shrink-0 text-right">
                <span className="block text-lg font-black leading-none tabular-nums text-osu-pink-light sm:text-xl">{upload.plays.toLocaleString("en-US")}</span>
                <span className="mt-1 block text-[11px] uppercase leading-none text-osu-f1">{t`${plural(upload.plays, { one: "play", other: "plays" })}`}</span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => onRemove(upload)}
              aria-label={t`Remove the upload from ${label}`}
              title={t`Remove upload`}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-osu-f1 transition-colors cursor-pointer hover:bg-osu-red-light/10 hover:text-osu-red-light"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

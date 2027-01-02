import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useLingui } from "@lingui/react/macro";
import type { LiveRecentRatingMissingReason } from "#/lib/live-backend";
import { LN_AXIS_META, OVERALL_AXIS_META } from "#/lib/skill-axes";
import { formatDanValue } from "#/lib/dan-images";
import { DanMark } from "./DanMark";
import { playHeadlineRating, type RecentPlayRatingView } from "./recent-play-ratings";

export function RecentPlayRatingCells({ rating, keyCount, hideDan, compact = false }: {
  rating?: RecentPlayRatingView | null;
  keyCount: number;
  hideDan: boolean;
  compact?: boolean;
}) {
  const { t } = useLingui();
  const dan = rating?.dan;
  const headline = playHeadlineRating(rating, keyCount);
  // Grey, as on the play's card: a play at least as good holds its place.
  const uncounted = rating?.msd == null && rating?.onRequest === "retry";
  const cell = compact ? "inline-flex items-center gap-1" : "flex w-[4.5rem] flex-col items-end justify-center gap-1 text-right";
  // Nothing to show on either side reads as one line. A value still on its way
  // (loading, queued, or a failed lookup to retry) keeps its own cell.
  const settled = rating !== undefined && !rating?.loadError && !rating?.calculating
    && !isPending(rating?.missing?.msd, rating) && (hideDan || !isPending(rating?.missing?.dan, rating));
  if (settled && !headline && (hideDan || !dan)) {
    const danReasonDiffers = !hideDan && (rating?.missing?.dan ?? "not_analyzed") !== (rating?.missing?.msd ?? "not_analyzed");
    // Off compact it spans the columns it stands in for, so the rows stay lined up.
    return <div className={compact ? "inline-flex items-center" : `flex items-center justify-end ${hideDan ? "w-[4.5rem]" : "w-[9.5rem]"}`}>
      <StatusButton name={t`No ratings`} tip={<>
        {danReasonDiffers && <span className="mb-1.5 block"><MissingReason dan reason={rating?.missing?.dan} rating={rating} /></span>}
        <MissingReason reason={rating?.missing?.msd} rating={rating} />
      </>}>{t`No ratings`}</StatusButton>
    </div>;
  }
  return <>
    {!hideDan && <div className={cell}>
      {dan ? <DanMark label={dan.label ?? formatDanValue(dan.rawDan, 1)} keyCount={keyCount} side={dan.side} compact={compact} />
        : <RatingStatus axis={t`Dan`} dan reason={rating?.missing?.dan} rating={rating} compact={compact} />}
    </div>}
    <div className={cell}>
      {headline ? <>
        <span className={`${compact ? "text-xs" : "text-sm"} font-bold leading-none tabular-nums ${uncounted ? "text-osu-f1" : ""}`} style={{ color: uncounted ? undefined : (headline.ln ? LN_AXIS_META : OVERALL_AXIS_META).color }}>{headline.value.toFixed(2)}</span>
        <span className="text-[10px] font-semibold leading-none text-osu-f1">{headline.ln ? t`LN` : t`Rating`}</span>
      </> : <RatingStatus axis={t`Rating`} reason={rating?.missing?.msd} rating={rating?.calculating ? undefined : rating} compact={compact} />}
    </div>
  </>;
}

function isPending(reason: LiveRecentRatingMissingReason | undefined, rating: RecentPlayRatingView | null | undefined) {
  return reason === "pending" && rating?.pending === true;
}

function MissingReason({ dan = false, reason, rating }: {
  dan?: boolean;
  reason?: LiveRecentRatingMissingReason;
  rating?: RecentPlayRatingView | null;
}) {
  const { t } = useLingui();
  return <>{isPending(reason, rating)
    ? t`Analysis is scheduled. This rating will update here automatically when the result is ready. Some plays may not qualify for a rating.`
    : dan && reason === "not_retained" ? t`This attempt is no longer stored, so its dan credit cannot be checked.`
    : dan && reason === "below_bar" ? t`This play is under the accuracy that credits a dan on this chart.`
    : dan && reason === "low_od" ? (rating?.danMinOd != null
      ? t`This chart's OD is under the dan minimum (OD ${rating.danMinOd}).`
      : t`This chart's OD is under the dan minimum.`)
    : dan && reason === "excluded" ? t`This play does not count toward dan.`
    : dan && reason === "failed_play" ? t`Failed plays do not credit a dan.`
    : reason === "not_retained" ? t`This attempt has no saved rating. Skill ratings keep selected plays, so a weaker repeat may have none.`
    : reason === "below_floor" ? t`This play is below the accuracy needed for a rating.`
    : reason === "excluded" ? t`This play is excluded from skill ratings.`
    : reason === "failed_play" ? t`Failed plays do not receive a rating.`
    : reason === "chart_changed" ? t`The chart changed after this play, so its rating cannot be verified.`
    : reason === "chart_disabled" ? t`This chart does not count toward skill or dan ratings for now.`
    : reason === "unsupported" ? t`A rating is not supported for this chart or mod combination.`
    : t`No rating is available, and no analysis is currently scheduled.`}</>;
}

function RatingStatus({ axis, dan = false, reason, rating, compact }: {
  axis: string;
  dan?: boolean;
  reason?: LiveRecentRatingMissingReason;
  rating?: RecentPlayRatingView | null;
  compact: boolean;
}) {
  const { t } = useLingui();
  const loading = rating === undefined;
  const label = loading ? t`Loading…` : rating?.loadError ? t`Retry` : isPending(reason, rating) ? t`Pending` : t`Unavailable`;
  const text = <>{label}<span className={compact ? "ml-1" : "mt-1 block"}>{axis}</span></>;
  if (loading) return <span className="text-[10px] leading-tight text-osu-f1" aria-label={`${axis}: ${label}`}>{text}</span>;
  return <StatusButton
    name={`${axis}: ${label}`}
    onPress={rating?.loadError ? () => rating.onRetry?.() : undefined}
    tip={rating?.loadError ? t`Ratings could not be loaded. Tap Retry to try again.` : <MissingReason dan={dan} reason={reason} rating={rating} />}
  >{text}</StatusButton>;
}

/* A status that explains itself on hover, focus or tap. */
function StatusButton({ name, tip, onPress, children }: {
  name: string;
  tip: ReactNode;
  onPress?: () => void;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const tipRef = useRef<HTMLSpanElement>(null);
  // It hangs from the button's right edge, which near the left of a phone
  // would put its start off the screen.
  useLayoutEffect(() => {
    const element = tipRef.current;
    if (!open || !element) return;
    const overflow = 8 - element.getBoundingClientRect().left;
    if (overflow > 0) element.style.right = `${-overflow}px`;
  }, [open]);
  return <span className="pointer-events-auto relative inline-flex" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
    <button
      type="button"
      aria-label={name}
      aria-describedby={open ? id : undefined}
      onClick={(event) => { event.preventDefault(); event.stopPropagation(); if (onPress) onPress(); else setOpen(true); }}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
      onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); setOpen(false); } }}
      className="rounded text-right text-[10px] leading-tight text-osu-f1 hover:text-osu-l2 focus-visible:outline-osu-pink-light"
    >
      {children}
    </button>
    {open && <span ref={tipRef} id={id} role="tooltip" className="absolute right-0 bottom-full z-30 mb-2 w-56 rounded-lg border border-osu-b2/50 bg-osu-b5 px-3 py-2 text-left text-xs leading-relaxed text-osu-l2 shadow-xl">
      {tip}
    </span>}
  </span>;
}

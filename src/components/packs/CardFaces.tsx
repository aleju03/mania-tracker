import { useLingui } from "@lingui/react/macro";
import { Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { LivePackCardFace } from "#/lib/live-backend";
import type { CollectedCard } from "#/lib/pack-collection";
import { cardThumbnailKeyForCollectionCard, getMemoryCardThumbnail } from "./cardThumbnailCache";
import { useCardThumbnails } from "./useCardThumbnails";
import { useShownNames } from "../ui/UsernameText";

/* One way a card can look: its holder's own face (serial null), or the face a
   gifted copy arrived with. `card` is the holding drawn with that face. */
export interface CardFaceOption {
  serial: number | null;
  card: CollectedCard;
  face: LivePackCardFace | null;
}

const FACE_WIDTH = 46;
const FACE_GAP = 10;
/* A small card and the gap after it. */
const CARD_FACE_PITCH = (FACE_WIDTH * 7) / 5 + FACE_GAP;
/* How far the strip fades at an end that has more past it. */
const FADE = 30;

/* The faces a card can be turned to, as one strip of small cards: a column
   beside the card, as tall as it, or a row under it on a narrow screen. The
   one on screen is outlined; the one the holder's tile wears carries a check.

   The strip never grows past the card. A card with more faces than fit (one
   collected from many people's pulls) scrolls inside it, with the end that
   has more fading out under a small arrow; there is no scrollbar, and the
   wheel, a swipe, the arrows here and the arrow keys all move it. */
export function CardFaces({
  options,
  viewed,
  worn,
  onView,
  layout,
  length,
}: {
  options: CardFaceOption[];
  viewed: number | null;
  worn: number | null;
  onView: (serial: number | null) => void;
  layout: "column" | "row";
  /* Column: the card's height, which the strip may fill. */
  length?: number;
}) {
  const { t } = useLingui();
  const shown = useShownNames();
  const { onThumbnailError } = useCardThumbnails(options.map((option) => option.card));
  const column = layout === "column";
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const activeRef = useRef<HTMLButtonElement | null>(null);
  // Whether there is more past each end.
  const [more, setMore] = useState({ before: false, after: false });
  const measure = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const at = column ? el.scrollTop : el.scrollLeft;
    const room = column ? el.scrollHeight - el.clientHeight : el.scrollWidth - el.clientWidth;
    const next = { before: at > 2, after: at < room - 2 };
    setMore((current) => (current.before === next.before && current.after === next.after ? current : next));
  }, [column]);
  useEffect(() => {
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [measure, options.length, length]);
  // The face on screen stays in view when the keyboard moves past an end.
  useEffect(() => {
    activeRef.current?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [viewed]);
  const page = (direction: 1 | -1) => {
    const el = scrollerRef.current;
    if (!el) return;
    const by = Math.max(CARD_FACE_PITCH, (column ? el.clientHeight : el.clientWidth) - CARD_FACE_PITCH) * direction;
    el.scrollBy({ top: column ? by : 0, left: column ? 0 : by, behavior: "smooth" });
  };
  const fade = `linear-gradient(to ${column ? "bottom" : "right"}, ${more.before ? "transparent" : "black"} 0, black ${FADE}px, black calc(100% - ${FADE}px), ${more.after ? "transparent" : "black"} 100%)`;
  const arrow = "absolute z-10 grid h-6 w-6 cursor-pointer place-items-center rounded-full bg-black/70 text-white/90 transition-colors hover:bg-black hover:text-white";
  return (
    <div className={column ? "relative flex flex-col justify-center" : "relative"} style={column ? { height: length } : undefined}>
      <div
        ref={scrollerRef}
        onScroll={measure}
        className={`flex p-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${column ? "max-h-full flex-col overflow-y-auto" : "max-w-[92vw] overflow-x-auto"}`}
        style={{ gap: FACE_GAP, maskImage: fade, WebkitMaskImage: fade, scrollPadding: FADE }}
      >
        {options.map((option) => {
          const thumbnail = getMemoryCardThumbnail(cardThumbnailKeyForCollectionCard(option.card));
          const active = option.serial === viewed;
          const from = option.face?.from ?? null;
          const label = from ? t`From ${shown(from.userId, from.username)}` : option.face ? t`Gifted copy` : t`Own card`;
          return (
            <button
              key={option.serial ?? "own"}
              ref={active ? activeRef : undefined}
              type="button"
              onClick={() => onView(option.serial)}
              aria-pressed={active}
              data-card-face={option.serial ?? "own"}
              aria-label={label}
              title={label}
              style={{ width: FACE_WIDTH }}
              className={`relative block shrink-0 cursor-pointer rounded-[5px] transition ${active ? "opacity-100 ring-2 ring-white" : "opacity-60 hover:opacity-100"}`}
            >
              {thumbnail ? (
                <img
                  src={thumbnail}
                  alt=""
                  draggable={false}
                  onError={() => onThumbnailError(option.card)}
                  className="block aspect-[5/7] w-full rounded-[5px] object-cover"
                />
              ) : (
                <span className="block aspect-[5/7] w-full rounded-[5px] bg-osu-b3" />
              )}
              {option.serial === worn ? (
                <span className="absolute -bottom-1 -right-1 grid h-4 w-4 place-items-center rounded-full bg-white text-black">
                  <Check className="h-3 w-3" strokeWidth={3} aria-hidden="true" />
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
      {more.before ? (
        <button type="button" onClick={() => page(-1)} aria-label={t`Previous`} className={`${arrow} ${column ? "left-1/2 top-0 -translate-x-1/2" : "left-0 top-1/2 -translate-y-1/2"}`}>
          {column ? <ChevronUp className="h-4 w-4" aria-hidden="true" /> : <ChevronLeft className="h-4 w-4" aria-hidden="true" />}
        </button>
      ) : null}
      {more.after ? (
        <button type="button" onClick={() => page(1)} aria-label={t`Next`} className={`${arrow} ${column ? "bottom-0 left-1/2 -translate-x-1/2" : "right-0 top-1/2 -translate-y-1/2"}`}>
          {column ? <ChevronDown className="h-4 w-4" aria-hidden="true" /> : <ChevronRight className="h-4 w-4" aria-hidden="true" />}
        </button>
      ) : null}
    </div>
  );
}

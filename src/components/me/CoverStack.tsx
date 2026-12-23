import { FALLBACK_COVER_URL } from "../player/ScoreRows";
import { CompanellaMark } from "../ui/CompanellaMark";

/** Three covers fanned out in a play row's thumbnail slot, or the import mark when there are fewer. */
export function CoverStack({ covers }: { covers: string[] }) {
  return (
    <span className="relative block h-10 w-16 shrink-0 sm:h-12 sm:w-20" aria-hidden>
      {covers.length >= 3 ? covers.slice(0, 3).map((cover, index) => (
        <img
          key={index}
          src={cover}
          alt=""
          loading="lazy"
          onError={(event) => {
            if (!event.currentTarget.src.endsWith(FALLBACK_COVER_URL)) event.currentTarget.src = FALLBACK_COVER_URL;
          }}
          className="absolute rounded-md object-cover ring-2 ring-osu-b4"
          style={{ zIndex: 3 - index, right: `${index * 17}%`, top: `${index * 9}%`, height: `${100 - index * 18}%`, width: "66%" }}
        />
      )) : (
        <span className="flex h-full w-full items-center justify-center rounded-md bg-osu-b3/45"><CompanellaMark app="mania-bridge" imported className="h-6 w-6" /></span>
      )}
    </span>
  );
}

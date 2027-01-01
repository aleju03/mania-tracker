import type { ReactNode } from "react";

/* The score card footer's icon buttons: what sits past the labelled actions. */
export const CARD_ICON_ACTION = "h-[34px] w-[34px] shrink-0 place-items-center rounded-lg bg-white/[0.07] text-osu-l2 transition-colors cursor-pointer hover:bg-white/[0.12] hover:text-white disabled:cursor-default disabled:opacity-50";

/** What an icon button has to say once pressed, over it, so the row never moves. */
export function CardIconNote({ children, error = false }: { children: ReactNode; error?: boolean }) {
  return (
    <span
      role={error ? "alert" : "status"}
      className={`absolute bottom-full right-0 z-10 mb-2 w-max max-w-[260px] rounded-lg bg-osu-b3 px-2.5 py-1.5 text-[12px] font-semibold shadow-lg ${error ? "text-osu-red-light" : "text-white"}`}
    >
      {children}
    </span>
  );
}

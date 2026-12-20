import { useId, type ReactNode } from "react";

export const PENCIL_INK = "var(--color-osu-l2)";
export const PENCIL_ACCENT = "var(--color-osu-h1)";

/* A hand-drawn SVG, as on the /bbcode margins: every path is drawn twice, the
   second pass offset and faint, through a light roughen, so the lines read as
   pencil. */
export function PencilSketch({ viewBox, className, stroke = PENCIL_INK, preserveAspectRatio, children }: {
  viewBox: string;
  className?: string;
  stroke?: string;
  preserveAspectRatio?: string;
  children: ReactNode;
}) {
  const filterId = `pencil-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  return (
    <svg
      aria-hidden
      viewBox={viewBox}
      preserveAspectRatio={preserveAspectRatio}
      className={className}
      fill="none"
      stroke={stroke}
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <filter id={filterId}>
        <feTurbulence type="fractalNoise" baseFrequency="0.02" numOctaves={2} seed={7} />
        <feDisplacementMap in="SourceGraphic" scale={1.6} />
      </filter>
      <g filter={`url(#${filterId})`}>
        <g>{children}</g>
        <g transform="translate(0.9 -0.7)" opacity={0.4}>{children}</g>
      </g>
    </svg>
  );
}

/** A button outlined in the same pencil line as the drawing above it. */
export function PencilButton({ onClick, disabled, children }: { onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="group relative mt-1 cursor-pointer px-6 py-2.5 text-[13px] font-semibold text-osu-pink disabled:cursor-default disabled:opacity-60"
    >
      <PencilSketch
        viewBox="0 0 120 40"
        preserveAspectRatio="none"
        stroke={PENCIL_ACCENT}
        className="absolute inset-0 h-full w-full overflow-visible"
      >
        <path
          d="M 7 3 C 3 3 2 5 2 9 L 2.5 32 C 2.5 36 4 37.5 8 37.5 L 112 37 C 116 37 118 35 118 31 L 117.5 8 C 117.5 4 116 2.5 112 2.5 Z"
          fill={PENCIL_ACCENT}
          className="[fill-opacity:0] transition-[fill-opacity] group-hover:[fill-opacity:0.15]"
        />
      </PencilSketch>
      <span className="relative">{children}</span>
    </button>
  );
}

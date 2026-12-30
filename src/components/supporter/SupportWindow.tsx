import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useLingui } from "@lingui/react/macro";
import { X } from "lucide-react";

import { useBodyScrollLock } from "../../lib/use-body-scroll-lock";

const FOCUSABLE = "a[href], button:not([disabled]), input:not([disabled]), iframe, [tabindex]:not([tabindex='-1'])";

/* A window over /support. Not a <dialog>: showModal() puts one above
   everything else, and the thank-you that plays when a payment lands
   (SupporterWelcomeOverlay) would run behind it.

   `keep` leaves what is inside mounted, only hidden, once it has been shown:
   the payment window holds a Ko-fi form someone may be halfway through and the
   checks that wait for a crypto or lava.top payment. */
export function SupportWindow({ open, onClose, title, width, keep = false, children }: { open: boolean; onClose: () => void; title: string; width: string; keep?: boolean; children: ReactNode }) {
  const { t } = useLingui();
  const titleId = useId();
  const cardRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useBodyScrollLock(open);

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const card = cardRef.current;
    card?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCloseRef.current();
      if (event.key !== "Tab" || !card) return;
      // Tab goes round inside the window
      const stops = [...card.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((stop) => stop.getClientRects().length > 0);
      const first = stops[0], last = stops[stops.length - 1];
      const at = document.activeElement;
      const outside = !card.contains(at);
      if (event.shiftKey ? at === first || at === card || outside : at === last || outside) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [open]);

  if (typeof document === "undefined" || (!open && !keep)) return null;
  return createPortal(
    <div
      hidden={!open}
      className={`fixed inset-0 z-[140] items-center justify-center bg-black/70 p-2 sm:p-6 ${open ? "flex" : ""}`}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={cardRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`max-h-full w-full ${width} overflow-y-auto overflow-x-hidden overscroll-contain rounded-2xl bg-osu-b5 text-white outline-none`}
      >
        <div className="sticky top-0 z-20 flex items-center justify-between gap-4 bg-osu-b5 px-5 py-3.5">
          <h2 id={titleId} className="text-[18px] font-bold">{title}</h2>
          <button type="button" onClick={onClose} aria-label={t`Close`} className="grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-full bg-osu-b4 text-osu-l2 transition-colors hover:text-white">
            <X size={17} aria-hidden="true" />
          </button>
        </div>
        <div className="px-3 pb-4 sm:px-5">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

/** Whether a kept window's inside is mounted: from its first showing on. */
export function useKeptOpen(wanted: boolean): boolean {
  const [kept, setKept] = useState(false);
  useEffect(() => {
    if (wanted) setKept(true);
  }, [wanted]);
  return wanted || kept;
}

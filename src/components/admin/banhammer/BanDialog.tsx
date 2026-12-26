import { useEffect } from "react";
import { createPortal } from "react-dom";

import { useBodyScrollLock } from "../../../lib/use-body-scroll-lock";

const CHOICE = "block w-full cursor-pointer rounded-lg px-4 py-3 text-left transition-[filter] duration-[120ms] hover:brightness-110";

/* The two sizes of a ban. Either can be undone from the Decided tab. */
export function BanDialog({ username, canBanPlayer, canBanImports, onPick, onClose }: {
  username: string;
  canBanPlayer: boolean;
  canBanImports: boolean;
  onPick: (action: "ban_imports" | "ban") => void;
  onClose: () => void;
}) {
  useBodyScrollLock(true);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return createPortal(
    <div
      className="fixed inset-0 z-[140] flex justify-center overflow-y-auto bg-black/70 p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Ban ${username}`}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="my-auto w-full max-w-sm space-y-2.5 rounded-xl bg-osu-b5 p-4">
        <h2 className="pb-1 text-[17px] font-bold text-white">Ban {username}</h2>
        {canBanImports ? (
          <button type="button" autoFocus onClick={() => onPick("ban_imports")} className={`${CHOICE} bg-osu-b3`}>
            <span className="block text-[15px] font-semibold text-white">Only imports</span>
            <span className="mt-0.5 block text-[13px] text-osu-l2">Removes every import and blocks new ones. Their osu! plays stay.</span>
          </button>
        ) : null}
        {canBanPlayer ? (
          <button type="button" onClick={() => onPick("ban")} className={`${CHOICE} bg-[#d3202d]`}>
            <span className="block text-[15px] font-semibold text-white">The whole player</span>
            <span className="mt-0.5 block text-[13px] text-white/85">Also stops tracking them and takes them off rankings, snipes and packs.</span>
          </button>
        ) : null}
        <button type="button" onClick={onClose} className="w-full cursor-pointer rounded-lg py-2.5 text-[14px] font-semibold text-osu-l2 hover:text-white">
          Cancel
        </button>
      </div>
    </div>,
    document.body,
  );
}

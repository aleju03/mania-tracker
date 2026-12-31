import { useNavigate } from "@tanstack/react-router";
import { useLingui } from "@lingui/react/macro";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { useAuth } from "../../lib/auth-context";
import { forgetLiveSupporterLook, setSupporterFrameLocally } from "../../lib/live-backend";
import { framedAvatarStyle, type SupporterAvatarFrameId } from "../../lib/supporter-avatar-frames";
import { fetchSupporterLookState, reportWorkshopFrame, saveSupporterFrameSetting } from "../../lib/supporter-look-settings";
import { startSupporterProfilePreview } from "../../lib/supporter-preview";
import type { SupporterProfileThemeId } from "../../lib/supporter-profile-themes";
import { useBodyScrollLock } from "../../lib/use-body-scroll-lock";
import type { SubmittedFrame } from "../../lib/workshop-frames";
import { frameOverhangMargins, SupporterAvatarFrame } from "../player/SupporterAvatarFrame";
import { useShownNames } from "../ui/UsernameText";
import { ReportModal } from "./CustomThemeCredit";
import { ProfileThemeBackdrop } from "./ProfileThemeBackdrop";

/* A player-made frame opened over the workshop page: the viewer's avatar
   wearing it, playing, on the theme its tile stood on. A supporter can wear
   it from here; anyone else signed in can try it on their own profile. */
export function FramePreviewModal({ frame, theme, avatar, onClose }: {
  frame: SubmittedFrame;
  theme: SupporterProfileThemeId;
  avatar: string | undefined;
  onClose: () => void;
}) {
  const shown = useShownNames();
  const { t } = useLingui();
  const { viewer } = useAuth();
  const navigate = useNavigate();
  const [supporter, setSupporter] = useState<boolean | null>(null);
  const [worn, setWorn] = useState<SupporterAvatarFrameId | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [reporting, setReporting] = useState(false);
  // Escape closes the report first, and only then the preview under it
  const reportingRef = useRef(false);
  reportingRef.current = reporting;
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useBodyScrollLock(true);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !reportingRef.current) closeRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!viewer) return;
    let alive = true;
    fetchSupporterLookState().then((state) => {
      if (!alive) return;
      setSupporter(state.supporter);
      setWorn(state.frame);
    }).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [viewer?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const wear = async (next: SupporterAvatarFrameId | null) => {
    if (!viewer) return;
    setBusy(true);
    setStatus(null);
    try {
      await saveSupporterFrameSetting({ data: { frame: next } });
      forgetLiveSupporterLook(viewer.id);
      setSupporterFrameLocally(viewer.id, next);
      setWorn(next);
    } catch (cause) {
      setStatus(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };
  const preview = () => {
    if (!viewer) return;
    startSupporterProfilePreview(viewer.id, { frame: frame.id });
    void navigate({ to: "/player/$username", params: { username: viewer.username } });
  };

  const primary = "h-9 cursor-pointer rounded-full bg-osu-pink px-4 text-[12.5px] font-semibold text-white transition hover:brightness-110 disabled:cursor-default disabled:opacity-60";
  const quiet = "h-9 cursor-pointer rounded-full px-3 text-[12.5px] font-semibold text-osu-f1 hover:text-white";
  return createPortal(
    <div
      className="fixed inset-0 z-[130] flex justify-center overflow-y-auto bg-black/75 py-3 pl-3 pr-[calc(0.75rem+var(--modal-scrollbar-compensation,0px))]"
      role="dialog"
      aria-modal="true"
      aria-label={frame.name}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="my-auto w-full max-w-[520px] overflow-hidden rounded-xl bg-osu-b5">
        <div className="relative grid h-[320px] place-items-center overflow-hidden">
          <ProfileThemeBackdrop theme={theme} maxPixels={500_000} className="absolute inset-0" />
          <FramedAvatar frame={frame.id} avatar={avatar} size={150} live />
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3 p-4">
          <div className="min-w-0 flex-1 basis-[160px]">
            <h2 className="break-words text-[16px] font-bold text-white">{frame.name}</h2>
            <p className="mt-0.5 truncate text-[12px] text-osu-f1">{t`by ${shown(frame.submittedBy.id, frame.submittedBy.username)}`}</p>
          </div>
          <div className="flex flex-wrap items-center gap-1">
            {viewer && supporter === true ? (
              worn === frame.id
                ? <button type="button" disabled={busy} onClick={() => void wear(null)} className={primary}>{t`Take off`}</button>
                : <button type="button" disabled={busy} onClick={() => void wear(frame.id)} className={primary}>{t`Use`}</button>
            ) : null}
            {viewer && supporter === false ? <button type="button" onClick={preview} className={primary}>{t`Preview on my profile`}</button> : null}
            {viewer && viewer.id !== frame.submittedBy.id ? <button type="button" onClick={() => setReporting(true)} className={quiet}>{t`Report`}</button> : null}
            <button type="button" onClick={onClose} className={quiet}>{t`Close`}</button>
          </div>
          {status ? <p className="w-full text-[12px] text-osu-l2">{status}</p> : null}
        </div>
      </div>
      {reporting ? (
        <ReportModal
          title={t`Report this frame`}
          onClose={() => setReporting(false)}
          onSend={async (kind, note) => {
            await reportWorkshopFrame({ data: { id: frame.id, kind, note } });
            setStatus(t`Thanks, the report was sent.`);
          }}
        />
      ) : null}
    </div>,
    document.body,
  );
}

/* The viewer's avatar `size` px wide wearing a frame, with room for the frame's art. */
export function FramedAvatar({ frame, avatar, size, live = false }: { frame: SupporterAvatarFrameId; avatar: string | undefined; size: number; live?: boolean }) {
  return (
    <div className="relative shrink-0" style={frameOverhangMargins(frame, `${size}px`)}>
      <div className="overflow-hidden bg-osu-b3 shadow-[0_10px_30px_rgba(0,0,0,0.45)]" style={{ width: size, height: size, ...framedAvatarStyle(frame) }}>
        {avatar ? <img src={avatar} alt="" className="h-full w-full object-cover" /> : null}
      </div>
      <SupporterAvatarFrame frame={frame} still={!live} />
    </div>
  );
}

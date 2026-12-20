import { useState, type ReactNode } from "react";
import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";

import { formatDate } from "../../lib/format";
import { useLocale } from "../../lib/locale-context";
import { cancelSelfDeletion, restartAfterSelfDeletion, type SelfDeletionStatus } from "../../lib/self-deletion";
import { PencilButton } from "../ui/Pencil";
import { useRosterOptIn } from "./RosterOptInCard";
import { DeletionDateDoodle, ErasedChartDoodle, UnpluggedDoodle } from "./TrackingDoodles";
import { showTrackingStartedToast } from "./TrackingToasts";

/* What a player sees in place of their stats (or their own profile) once they
   stopped tracking or asked for a deletion: a drawing of the state, one line
   on it, and the way back. Laid out like the offline screen. */
function StateScreen({ doodle, title, body, action, links, error }: {
  doodle: ReactNode;
  title: string;
  body: string;
  action?: ReactNode;
  links?: Array<{ label: string; onClick: () => void }>;
  error?: string | null;
}) {
  return (
    <div className="flex flex-col items-center gap-3 px-4 py-10 text-center sm:py-14">
      {doodle}
      <h2 className="mt-4 text-lg font-bold text-white">{title}</h2>
      <p className="max-w-md text-sm leading-relaxed text-osu-f1">{body}</p>
      {action}
      {error ? <div role="alert" className="text-[12px] text-osu-red-light">{error}</div> : null}
      {links?.length ? (
        <div className="mt-1 flex flex-wrap justify-center gap-x-2">
          {links.map((link) => (
            <button
              key={link.label}
              type="button"
              onClick={link.onClick}
              className="cursor-pointer px-2 py-2 text-[12px] font-semibold tabular-nums text-osu-f1 transition-colors hover:text-osu-red-light"
            >
              {link.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function TrackingStoppedScreen({ stoppedAt, playCount, error, onRemovePlays, onDeleteData, onTracked }: {
  stoppedAt: string;
  playCount: number;
  error?: string | null;
  onRemovePlays: () => void;
  onDeleteData: () => void;
  onTracked: () => void;
}) {
  const { t } = useLingui();
  const locale = useLocale();
  const { status, message, track } = useRosterOptIn(onTracked);
  const busy = status === "pending" || status === "done";
  const stoppedOn = formatDate(stoppedAt, "UTC", locale);
  return (
    <StateScreen
      doodle={<UnpluggedDoodle />}
      title={t`You stopped tracking on ${stoppedOn}`}
      body={playCount > 0
        ? t`New plays aren't recorded. The plays recorded before stay on your profile.`
        : t`New plays aren't recorded.`}
      action={<PencilButton onClick={() => void track()} disabled={busy}>{busy ? t`Adding you…` : t`Track my plays again`}</PencilButton>}
      links={[
        ...(playCount > 0 ? [{ label: t`Remove my ${plural(playCount, { one: "# play", other: "# plays" })}`, onClick: onRemovePlays }] : []),
        { label: t`Delete my data`, onClick: onDeleteData },
      ]}
      error={message ?? error}
    />
  );
}

export function SelfDeletionScreen({ status, onChanged, onDeleteEverything }: {
  status: SelfDeletionStatus;
  /** The deletion was called off or tracking restarted, or the state moved on since it was read. */
  onChanged: () => void | Promise<void>;
  /** Offered where the rest can still be deleted too. */
  onDeleteEverything?: () => void;
}) {
  const { t } = useLingui();
  const locale = useLocale();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const everything = status.scope === "account";
  // Past the deadline the sweep may already be deleting; the backend refuses a cancel then.
  const pending = status.cancellable && Date.parse(status.finalizeAfter) > Date.now();
  const deleteDay = new Date(status.finalizeAfter);
  const deletesOn = formatDate(status.finalizeAfter, "UTC", locale);

  const keep = async () => {
    setBusy(true);
    setError(null);
    const result = await cancelSelfDeletion().catch(() => null);
    const moved = result?.ok === false && result.error !== "unavailable";
    if (!result?.ok) setError(moved ? t`It's too late to cancel.` : t`Couldn't cancel right now. Try again in a moment.`);
    if (result?.ok || moved) await onChanged();
    setBusy(false);
  };

  const restart = async () => {
    setBusy(true);
    setError(null);
    const result = await restartAfterSelfDeletion().catch(() => null);
    if (result?.ok === false && (result.error === "not_requested" || result.error === "not_finalized")) {
      // Already restarted in another tab, or asked for again: show what it is now.
      await onChanged();
    } else if (result?.ok) {
      // Not tracked when their country isn't: the page then offers it as it does to anyone.
      if (result.tracked) showTrackingStartedToast();
      await onChanged();
    } else {
      setError(t`Couldn't turn on tracking right now. Try again in a moment.`);
    }
    setBusy(false);
  };

  if (pending) {
    return (
      <StateScreen
        doodle={(
          <DeletionDateDoodle
            month={deleteDay.toLocaleDateString(locale, { month: "short", timeZone: "UTC" }).replace(".", "").toUpperCase()}
            day={String(deleteDay.getUTCDate())}
          />
        )}
        title={!everything
          ? t`Your profile gets deleted on ${deletesOn}`
          : status.profileDeleted
            ? t`Everything else gets deleted on ${deletesOn}`
            : t`Everything gets deleted on ${deletesOn}`}
        body={status.profileDeleted ? t`Your profile was already deleted.` : t`Your profile is hidden until then.`}
        action={(
          <PencilButton onClick={() => void keep()} disabled={busy}>
            {busy ? t`Restoring…` : everything && status.profileDeleted ? t`Keep the rest` : t`Keep my profile`}
          </PencilButton>
        )}
        links={onDeleteEverything ? [{ label: t`Delete everything`, onClick: onDeleteEverything }] : undefined}
        error={error}
      />
    );
  }
  if (!status.finalized) {
    return (
      <StateScreen
        doodle={<ErasedChartDoodle />}
        title={everything ? t`Everything is being deleted` : t`Your profile is being deleted`}
        body={t`This can take up to an hour.`}
        error={error}
      />
    );
  }
  return (
    <StateScreen
      doodle={<ErasedChartDoodle />}
      title={everything ? t`Everything was deleted` : t`Your profile was deleted`}
      body={t`Tracking starts over from what osu! still has. What was deleted doesn't come back.`}
      action={<PencilButton onClick={() => void restart()} disabled={busy}>{busy ? t`Adding you…` : t`Track my plays again`}</PencilButton>}
      links={onDeleteEverything ? [{ label: everything ? t`Delete what's new` : t`Delete everything`, onClick: onDeleteEverything }] : undefined}
      error={error}
    />
  );
}

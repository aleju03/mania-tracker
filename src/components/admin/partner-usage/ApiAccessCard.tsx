import { useCallback, useEffect, useMemo, useState } from "react";
import { formatNumber } from "../../../lib/format";
import {
  fetchAdminApiAccess,
  mutateAdminApiAccess,
  type AdminApiAccessEntry,
  type AdminApiAccessReport,
} from "../../../lib/admin-api-access";
import { fetchAdminApiKeys, mutateAdminApiKey, type AdminApiKey, type AdminApiKeysReport } from "../../../lib/admin-api-keys";
import { SectionCard } from "../SectionCard";

/*
 * Mania Tracker API users, as a wall of avatars with one player's panel beside
 * it. Access is open: every player who made a key (on /developers) shows here.
 * The panel holds the picked player's keys with their rate override and
 * revoke, plus pause and revoke for the player. Pausing stops a player's keys
 * and webhooks and keeps them from making new keys until resumed; revoking
 * also revokes their keys and deletes their webhooks, and leaves them paused.
 * The form at the bottom pauses a player before they make a key. Request
 * counts are written in batches, so the last few seconds may not show yet.
 */

const REFRESH_MS = 60_000;

type AccessAction = "grant" | "pause" | "revoke";
type KeyMutation = { action: "revoke" | "set-rate"; id: number; ratePerMinute?: number | null };
type SortKey = "requests" | "lastUsed" | "newest";

const SORTS: { key: SortKey; label: string }[] = [
  { key: "requests", label: "Requests" },
  { key: "lastUsed", label: "Last used" },
  { key: "newest", label: "Newest" },
];

function formatAgo(atMs: number, now: number): string {
  const mins = Math.max(0, Math.round((now - atMs) / 60_000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 48) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

const playerName = (entry: AdminApiAccessEntry) => entry.username ?? `#${entry.userId}`;

function sortEntries(entries: AdminApiAccessEntry[], sort: SortKey): AdminApiAccessEntry[] {
  const value = (entry: AdminApiAccessEntry) =>
    sort === "requests" ? entry.requests : sort === "lastUsed" ? entry.lastUsedAt ?? 0 : entry.grantedAt ?? entry.pausedAt ?? 0;
  return [...entries].sort((a, b) => value(b) - value(a) || (b.grantedAt ?? 0) - (a.grantedAt ?? 0) || a.userId - b.userId);
}

function PlayerAvatar({ userId, size, dim = false }: { userId: number; size: number; dim?: boolean }) {
  return (
    <img
      src={`https://a.ppy.sh/${userId}`}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      className={`shrink-0 rounded-lg bg-osu-b4 object-cover ${dim ? "opacity-40" : ""}`}
      style={{ width: size, height: size }}
    />
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div>
      <div className="text-[22px] font-bold leading-none text-osu-l1 tabular-nums">{value}</div>
      <div className="mt-1.5 text-[11px] text-osu-f1">{label}</div>
    </div>
  );
}

function PanelButton({ label, tone, busy, onClick }: { label: string; tone: "plain" | "go" | "danger"; busy: boolean; onClick: () => void }) {
  const colors = tone === "go"
    ? "text-emerald-300 hover:bg-emerald-500/20"
    : tone === "danger" ? "text-rose-300 hover:bg-rose-500/20" : "text-osu-f1 hover:text-white";
  return (
    <button
      type="button"
      disabled={busy}
      onClick={onClick}
      className={`h-7 cursor-pointer rounded-md bg-osu-b4 px-2.5 text-[11px] font-semibold disabled:opacity-40 ${colors}`}
    >
      {label}
    </button>
  );
}

function Face({ entry, selected, onSelect }: { entry: AdminApiAccessEntry; selected: boolean; onSelect: () => void }) {
  const paused = entry.status === "paused";
  const unused = entry.requests === 0;
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={`flex min-w-0 cursor-pointer flex-col items-center rounded-lg px-0.5 pb-1.5 pt-2 ${selected ? "bg-osu-b4" : "hover:bg-osu-b4/50"}`}
    >
      <PlayerAvatar userId={entry.userId} size={72} dim={unused || paused} />
      <div className="mt-1.5 w-full truncate text-center text-[12px] font-semibold text-osu-c2">{playerName(entry)}</div>
      {paused ? (
        <div className="mt-0.5 text-[11px] text-osu-yellow">Paused</div>
      ) : unused ? (
        <div className="mt-0.5 text-[11px] text-osu-f1">Never used</div>
      ) : (
        <div className="text-[15px] font-bold text-osu-l1 tabular-nums">{formatNumber(entry.requests)}</div>
      )}
    </button>
  );
}

function KeyRow({
  apiKey,
  defaultRate,
  now,
  busy,
  onRevoke,
  onRate,
}: {
  apiKey: AdminApiKey;
  defaultRate: number;
  now: number;
  busy: boolean;
  onRevoke: () => void;
  onRate: (rate: number | null) => void;
}) {
  const revoked = apiKey.revokedAt != null;
  const stored = apiKey.ratePerMinute == null ? "" : String(apiKey.ratePerMinute);
  const [rate, setRate] = useState(stored);
  useEffect(() => setRate(stored), [stored]);
  const changed = rate.trim() !== stored;
  return (
    <div className={`border-t border-white/[0.07] py-2.5 ${revoked ? "opacity-50" : ""}`}>
      <div className="flex items-baseline justify-between gap-3">
        <div className="min-w-0 truncate font-mono text-[12px] text-osu-c2">
          {apiKey.prefix}…{apiKey.label ? <span className="ml-1.5 font-sans text-osu-f1">{apiKey.label}</span> : null}
        </div>
        <div className="text-[15px] font-bold text-osu-l1 tabular-nums">{formatNumber(apiKey.requests)}</div>
      </div>
      <div className="mt-0.5 text-[11px] text-osu-f1">
        Created {formatAgo(apiKey.createdAt, now)}
        {revoked
          ? `, revoked ${formatAgo(apiKey.revokedAt ?? now, now)}`
          : apiKey.lastUsedAt ? `, last used ${formatAgo(apiKey.lastUsedAt, now)}` : ", never used"}
      </div>
      {revoked ? null : (
        <div className="mt-2 flex items-center gap-2">
          <input
            value={rate}
            onChange={(event) => setRate(event.target.value.replace(/[^0-9]/g, ""))}
            placeholder={String(defaultRate)}
            inputMode="numeric"
            className="h-7 w-14 rounded-md bg-osu-b4 px-2 text-right text-[12px] text-white tabular-nums outline-none placeholder:text-osu-f1/50"
            aria-label="Requests a minute"
          />
          <span className="text-[11px] text-osu-f1">/min</span>
          {changed ? <PanelButton label="Save" tone="plain" busy={busy} onClick={() => onRate(rate.trim() === "" ? null : Number(rate))} /> : null}
          <div className="ml-auto">
            <PanelButton label="Revoke key" tone="danger" busy={busy} onClick={onRevoke} />
          </div>
        </div>
      )}
    </div>
  );
}

function PlayerPanel({
  entry,
  keys,
  defaultRate,
  totalRequests,
  now,
  busy,
  onAccess,
  onKey,
}: {
  entry: AdminApiAccessEntry;
  keys: AdminApiKey[] | null;
  defaultRate: number;
  totalRequests: number;
  now: number;
  busy: boolean;
  onAccess: (action: AccessAction) => void;
  onKey: (data: KeyMutation, confirmText?: string) => void;
}) {
  const [showRevoked, setShowRevoked] = useState(false);
  useEffect(() => setShowRevoked(false), [entry.userId]);
  const paused = entry.status === "paused";
  const name = playerName(entry);
  const revokedCount = keys?.filter((key) => key.revokedAt != null).length ?? 0;
  const shown = keys?.filter((key) => showRevoked || key.revokedAt == null) ?? [];
  return (
    <div className="border-t border-white/[0.07] pt-4 lg:border-l lg:border-t-0 lg:pl-[18px] lg:pt-0">
      <div className="flex items-center gap-3">
        <PlayerAvatar userId={entry.userId} size={56} />
        <div className="min-w-0">
          <a href={`/player/${entry.userId}`} className="block truncate text-lg font-bold leading-tight text-osu-c1 hover:text-white">
            {name}
          </a>
          <div className={`text-[11px] ${paused ? "text-osu-yellow" : "text-osu-f1"}`}>
            {paused
              ? `Paused ${entry.pausedAt ? formatAgo(entry.pausedAt, now) : ""}`
              : `First key ${entry.grantedAt ? formatAgo(entry.grantedAt, now) : "?"}, ${entry.lastUsedAt ? `last used ${formatAgo(entry.lastUsedAt, now)}` : "never used"}`}
          </div>
        </div>
      </div>
      <div className="mt-4 flex gap-7">
        <Stat value={formatNumber(entry.requests)} label="Requests" />
        <Stat value={`${totalRequests > 0 ? Math.round((entry.requests / totalRequests) * 100) : 0}%`} label="Of all requests" />
        {entry.webhooks > 0 ? <Stat value={formatNumber(entry.webhooks)} label={entry.webhooks === 1 ? "Webhook" : "Webhooks"} /> : null}
      </div>

      {keys ? (
        <div className="mt-4">
          <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold text-osu-f1">
            <span>Keys</span>
            {revokedCount > 0 ? (
              <button type="button" onClick={() => setShowRevoked((value) => !value)} className="cursor-pointer hover:text-white">
                {showRevoked ? "Hide revoked" : `Show ${revokedCount} revoked`}
              </button>
            ) : null}
          </div>
          {shown.length === 0 ? (
            <div className="border-t border-white/[0.07] py-2.5 text-[11px] text-osu-f1">No keys.</div>
          ) : shown.map((key) => (
            <KeyRow
              key={key.id}
              apiKey={key}
              defaultRate={defaultRate}
              now={now}
              busy={busy}
              onRevoke={() => onKey({ action: "revoke", id: key.id }, `Revoke ${key.prefix}… for ${name}?`)}
              onRate={(rate) => onKey({ action: "set-rate", id: key.id, ratePerMinute: rate })}
            />
          ))}
        </div>
      ) : null}

      <div className="mt-1 flex items-center gap-2 border-t border-white/[0.07] pt-3.5">
        {paused
          ? <PanelButton label="Resume" tone="go" busy={busy} onClick={() => onAccess("grant")} />
          : <PanelButton label="Pause" tone="plain" busy={busy} onClick={() => onAccess("pause")} />}
        <PanelButton label="Revoke access" tone="danger" busy={busy} onClick={() => onAccess("revoke")} />
      </div>
    </div>
  );
}

export function ApiAccessCard() {
  const [access, setAccess] = useState<AdminApiAccessReport | null>(null);
  const [keysReport, setKeysReport] = useState<AdminApiKeysReport | null>(null);
  const [unsupported, setUnsupported] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [input, setInput] = useState("");
  const [filter, setFilter] = useState("");
  const [sort, setSort] = useState<SortKey>("requests");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(async () => {
    const [accessResult, keysResult] = await Promise.all([fetchAdminApiAccess(), fetchAdminApiKeys()]);
    if (accessResult === null) setUnsupported(true);
    else setAccess(accessResult);
    setKeysReport(keysResult);
    setNow(Date.now());
  }, []);

  useEffect(() => {
    let cancelled = false;
    const refresh = () => {
      load().then(
        () => { if (!cancelled) setError(null); },
        (err) => { if (!cancelled) setError(err instanceof Error ? err.message : String(err)); },
      );
    };
    refresh();
    const id = window.setInterval(refresh, REFRESH_MS);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [load]);

  /* A change to a player moves their keys and the other way round, so both
     reports are read again after either. */
  const run = useCallback(async (change: () => Promise<unknown>): Promise<boolean> => {
    setBusy(true);
    try {
      await change();
      await load();
      setError(null);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      setBusy(false);
    }
  }, [load]);

  const entries = access?.entries ?? [];
  const sorted = useMemo(() => sortEntries(entries, sort), [entries, sort]);
  const needle = filter.trim().replace(/^@/, "").toLowerCase();
  const shown = needle
    ? sorted.filter((entry) => (entry.username ?? "").toLowerCase().includes(needle) || String(entry.userId).includes(needle))
    : sorted;
  const selected = shown.find((entry) => entry.userId === selectedId) ?? shown[0] ?? null;
  const totalRequests = entries.reduce((sum, entry) => sum + entry.requests, 0);
  const totalKeys = entries.reduce((sum, entry) => sum + entry.activeKeys, 0);
  const selectedKeys = selected && keysReport ? keysReport.keys.filter((key) => key.ownerUserId === selected.userId) : null;

  const onAccess = (entry: AdminApiAccessEntry, action: AccessAction) => {
    if (action === "revoke"
      && !window.confirm(`Revoke API access for ${playerName(entry)}? Their keys are revoked, their webhooks deleted, and they can't make new keys until resumed.`)) return;
    void run(() => mutateAdminApiAccess({ data: { action, user: String(entry.userId) } }));
  };

  return (
    <SectionCard title="API access">
      {unsupported ? (
        <div className="text-[11px] text-osu-f1">The live backend does not serve this report yet.</div>
      ) : (
        <div className="px-1 pb-1 pt-0.5">
          {error ? <div className="mb-2 text-[11px] text-osu-red">{error}</div> : null}
          {!access ? (
            <div className="text-[11px] text-osu-f1">Loading…</div>
          ) : (
            <>
              <div className="mb-3.5 flex flex-wrap items-center gap-x-7 gap-y-3">
                <Stat value={formatNumber(entries.length)} label="Players" />
                <Stat value={formatNumber(totalKeys)} label="Keys" />
                <Stat value={formatNumber(totalRequests)} label="Requests" />
                <div className="ml-auto flex flex-wrap items-center gap-x-7 gap-y-2">
                  <div className="flex rounded-md bg-osu-b4 p-0.5">
                    {SORTS.map((option) => (
                      <button
                        key={option.key}
                        type="button"
                        onClick={() => setSort(option.key)}
                        aria-pressed={sort === option.key}
                        className={`cursor-pointer rounded px-2.5 py-1 text-[12px] font-semibold ${sort === option.key ? "bg-osu-b2 text-white" : "text-osu-f1 hover:text-white"}`}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                  <input
                    value={filter}
                    onChange={(event) => setFilter(event.target.value)}
                    placeholder="find player..."
                    aria-label="Find a player"
                    className="h-8 w-48 rounded-md bg-osu-b4 px-2.5 text-[13px] text-white outline-none placeholder:text-osu-f1/50"
                  />
                </div>
              </div>

              {entries.length === 0 ? (
                <div className="py-2 text-[11px] text-osu-f1">Nobody yet.</div>
              ) : (
                <div className="grid gap-y-4 lg:grid-cols-[minmax(0,1fr)_330px]">
                  <div className="grid content-start grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-x-1.5 gap-y-3 lg:pr-[18px]">
                    {shown.length === 0 ? (
                      <div className="col-span-full py-2 text-[11px] text-osu-f1">No player matches.</div>
                    ) : shown.map((entry) => (
                      <Face
                        key={entry.userId}
                        entry={entry}
                        selected={selected?.userId === entry.userId}
                        onSelect={() => setSelectedId(entry.userId)}
                      />
                    ))}
                  </div>
                  {selected ? (
                    <PlayerPanel
                      entry={selected}
                      keys={selectedKeys}
                      defaultRate={keysReport?.ratePerMinute ?? 0}
                      totalRequests={totalRequests}
                      now={now}
                      busy={busy}
                      onAccess={(action) => onAccess(selected, action)}
                      onKey={(data, confirmText) => {
                        if (confirmText && !window.confirm(confirmText)) return;
                        void run(() => mutateAdminApiKey({ data }));
                      }}
                    />
                  ) : null}
                </div>
              )}

              <div className="mt-4 flex flex-wrap items-center justify-between gap-x-5 gap-y-2 border-t border-white/[0.07] pt-3">
                <div className="text-[11px] text-osu-f1">
                  {keysReport
                    ? `${formatNumber(keysReport.ratePerMinute)} a minute per key unless set, ${formatNumber(keysReport.globalRatePerMinute)} a minute for all keys together.`
                    : null}
                </div>
                <form
                  className="flex items-center gap-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const user = input.trim();
                    if (!user) return;
                    void run(() => mutateAdminApiAccess({ data: { action: "pause", user } })).then((ok) => {
                      if (ok) setInput("");
                    });
                  }}
                >
                  <input
                    value={input}
                    onChange={(event) => setInput(event.target.value)}
                    placeholder="osu! id or @username"
                    aria-label="Player to pause"
                    className="h-7 w-48 rounded-md bg-osu-b4 px-2.5 text-[12px] text-white outline-none placeholder:text-osu-f1/50"
                  />
                  <PanelSubmit disabled={!input.trim() || busy} />
                </form>
              </div>
            </>
          )}
        </div>
      )}
    </SectionCard>
  );
}

function PanelSubmit({ disabled }: { disabled: boolean }) {
  return (
    <button
      type="submit"
      disabled={disabled}
      className="h-7 cursor-pointer rounded-md bg-osu-b4 px-2.5 text-[11px] font-semibold text-osu-f1 hover:text-white disabled:cursor-default disabled:opacity-40"
    >
      Pause player
    </button>
  );
}

import { useMemo, useState } from "react";
import { createFileRoute, notFound } from "@tanstack/react-router";

import { PageHeader } from "../components/layout/PageHeader";
import { MapDetailModal, type MapDetailPlayContext } from "../components/maps/MapDetailModal";
import { RemoveOwnPlayContext } from "../components/maps/OwnRemovePlayButton";
import { AuthContext, useAuth } from "../lib/auth-context";
import type { LiveMapSearchEntry } from "../lib/live-backend";

// Removing your own play from its card, on made-up plays: the real card and
// sheet, with a removal that only waits. Nothing is sent or deleted.
export const Route = createFileRoute("/dev/remove-play-preview")({
  beforeLoad: () => { if (!import.meta.env.DEV) throw notFound(); },
  head: () => ({ meta: [{ title: "Remove play preview" }, { name: "robots", content: "noindex, nofollow" }] }),
  component: RemovePlayPreview,
});

const PLAYER_ID = 900_000_001;
const COVER = "/images/headers/generic.jpg";
const PLAYS = [
  { title: "Midnight Circuit", version: "[4K] Expert", accuracy: 0.9943, rating: 27.52 },
  { title: "Paper Lanterns", version: "[4K] Another", accuracy: 1, rating: 24.18, long: true },
  { title: "Glass Harbor", version: "[4K] Oni", accuracy: 0.9588, rating: 31.4 },
];
type Play = (typeof PLAYS)[number] & { importId: string; long?: boolean };
type Outcome = "works" | "fails";
type Viewer = "own" | "other";

// A new id each round, since the card remembers the ones already removed.
const round = (n: number): Play[] => PLAYS.map((play, index) => ({ ...play, importId: `preview-${n}-${index}` }));

function entryOf(play: Play): LiveMapSearchEntry {
  return {
    beatmapId: 0, beatmapsetId: 0, title: play.title, artist: "Example artist", creator: "Preview", version: play.version,
    status: "", keyCount: 4, stars: 0, bpm: 0, length: 0, playCount: 0, lnCount: 0, primaryPattern: "", patterns: {},
    covers: { cover: COVER, "cover@2x": COVER, card: COVER, "card@2x": COVER, list: COVER, "list@2x": COVER, slimcover: COVER, "slimcover@2x": COVER },
  };
}

function contextOf(play: Play): MapDetailPlayContext {
  return {
    beatmapId: 0, username: "Preview player", accuracy: play.accuracy, pp: null, rateMod: play.long ? { acronym: "DT", rate: 1.35, pitched: false } : null, playedAt: "2026-12-30T21:00:00Z",
    source: "top", sourceLabel: "played on Stable", sentThrough: { name: "Hashi", to: "/hashi" }, mods: play.long ? ["DT", "HD"] : [],
    userId: PLAYER_ID, importId: play.importId,
    score: {
      statistics: play.long ? { count_geki: 12345, count_300: 3229, count_katu: 1204, count_100: 312, count_50: 128, count_miss: 145 } : { count_geki: 2400, count_300: 160, count_katu: 20, count_100: 8, count_50: 2, count_miss: 0 },
      maxCombo: 2590, totalScore: 984532, rank: "S", scoreUrl: null,
    } as MapDetailPlayContext["score"],
    rating: play.rating, skillRatings: { Overall: play.rating, Stream: play.rating - 1.2, Jumpstream: play.rating - 0.4, Handstream: play.rating - 2.1, Technical: play.rating - 3.3 },
    ratingLabel: "Overall", ratingColor: "#ff66aa",
  };
}

function RemovePlayPreview() {
  const auth = useAuth();
  const [outcome, setOutcome] = useState<Outcome>("works");
  const [viewer, setViewer] = useState<Viewer>("own");
  const [rounds, setRounds] = useState(0);
  const [plays, setPlays] = useState(() => round(0));
  const [open, setOpen] = useState<Play | null>(null);

  const previewAuth = useMemo(() => ({
    ...auth,
    canUseAdminFeatures: false,
    viewer: { ...auth.viewer, id: viewer === "own" ? PLAYER_ID : PLAYER_ID + 1, username: "Preview player" } as NonNullable<typeof auth.viewer>,
  }), [auth, viewer]);
  const removePlay = useMemo(() => async () => {
    await new Promise((resolve) => setTimeout(resolve, 900));
    return { ok: outcome === "works" };
  }, [outcome]);
  const reset = () => {
    setRounds(rounds + 1);
    setPlays(round(rounds + 1));
  };

  return (
    <div className="min-h-screen bg-osu-b5">
      <PageHeader iconSrc="/images/icons/beatmapsets.svg" title="remove play preview" />
      <main className="mx-auto max-w-[720px] space-y-5 px-4 py-6">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <Choice label="Viewed by" value={viewer} onChange={setViewer} options={[["own", "the player"], ["other", "someone else"]]} />
          <Choice label="Removing" value={outcome} onChange={setOutcome} options={[["works", "works"], ["fails", "fails"]]} />
          <button type="button" onClick={reset} className="text-[12px] font-semibold text-osu-l2 cursor-pointer hover:text-white">Bring plays back</button>
        </div>
        <div className="space-y-1.5">
          {plays.map((play) => (
            <button
              key={play.importId}
              type="button"
              onClick={() => setOpen(play)}
              className="flex w-full items-center justify-between rounded-lg bg-osu-b4 px-4 py-3 text-left cursor-pointer hover:brightness-110"
            >
              <span>
                <span className="block text-[14px] font-semibold text-white">{play.title}</span>
                <span className="block text-[12px] text-osu-f1">{play.version}</span>
              </span>
              <span className="text-[14px] font-semibold tabular-nums text-osu-l2">{(play.accuracy * 100).toFixed(2)}%</span>
            </button>
          ))}
          {plays.length === 0 ? <p className="py-6 text-center text-[13px] text-osu-f1">All removed.</p> : null}
        </div>
      </main>
      <AuthContext.Provider value={previewAuth}>
        <RemoveOwnPlayContext.Provider value={removePlay}>
          {open ? (
            <MapDetailModal
              entry={entryOf(open)}
              status="missing"
              play={contextOf(open)}
              onClose={() => setOpen(null)}
              onPlayRemoved={(importId) => {
                setPlays((current) => current.filter((play) => play.importId !== importId));
                setOpen(null);
              }}
            />
          ) : null}
        </RemoveOwnPlayContext.Provider>
      </AuthContext.Provider>
    </div>
  );
}

function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: Array<[T, string]>; onChange: (value: T) => void }) {
  return (
    <div className="flex items-center gap-1.5" role="group" aria-label={label}>
      <span className="text-[12px] text-osu-f1">{label}</span>
      {options.map(([id, text]) => (
        <button
          key={id}
          type="button"
          aria-pressed={value === id}
          onClick={() => onChange(id)}
          className={`rounded-md px-2.5 py-1 text-[12px] font-semibold cursor-pointer ${value === id ? "bg-osu-pink/15 text-white" : "text-osu-f1 hover:text-white"}`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

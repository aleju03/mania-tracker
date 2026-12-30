import { useEffect, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Trans, useLingui } from "@lingui/react/macro";

import { SUPPORTER_AVATAR_FRAMES } from "../../lib/supporter-avatar-frames";
import type { BuiltInCompanionId } from "../../lib/supporter-companions";
import { SUPPORTER_FOILS } from "../../lib/supporter-foils";
import { SUPPORTER_NAME_FONTS } from "../../lib/supporter-name-fonts";
import { SUPPORTER_NAME_STYLES } from "../../lib/supporter-name-styles";
import { SUPPORTER_PROFILE_THEMES, type SupporterProfileThemeId } from "../../lib/supporter-profile-themes";
import { SUPPORTER_RANKS } from "../../lib/supporter-ranks";
import { CompanionThumb } from "./Companion";
import { BinderBook, FoilCard, FrameThumb, SleeveCard } from "./LoadoutSlots";
import { profileThemeThumb, ProfileThemeSwatch } from "./ProfileThemeBackdrop";
import {
  CardShowcase,
  ClipShowcase,
  CompanionsShowcase,
  FramesShowcase,
  GiftShowcase,
  NamesShowcase,
  PacksShowcase,
  SHOWCASE_COMPANIONS,
  StatsShowcase,
  ThemesShowcase,
  useShowcaseViewer,
} from "./SupportShowcase";
import { SupporterStyledName } from "./SupporterNameStyle";
import { SupporterRankIcon, SupporterRankShowcase } from "./SupporterRankBadge";
import { SupportWindow } from "./SupportWindow";

/* What supporting brings, as a wall of tiles on /support: a still of the real
   thing on each, and the whole of it in a window when one is opened. An id is
   also its link, /support#frames. */

export const SUPPORT_PERK_IDS = ["themes", "frames", "names", "companions", "packs", "card", "stats", "sharing", "gift", "ranks"] as const;
export type SupportPerkId = (typeof SUPPORT_PERK_IDS)[number];
const WIDE: ReadonlySet<SupportPerkId> = new Set(["themes", "frames", "names", "companions", "packs", "ranks"]);

export function supportPerkFromHash(hash: string): SupportPerkId | null {
  return SUPPORT_PERK_IDS.find((id) => id === hash.replace(/^#/, "")) ?? null;
}

interface PerkText {
  title: string;
  count: ReactNode;
  body: ReactNode;
  /** A second line under the body: a way to make your own, or the finer terms. */
  more?: ReactNode;
}

function N({ value }: { value: number }) {
  return <>{value}</>;
}

function usePerkText(): Record<SupportPerkId, PerkText> {
  const { t } = useLingui();
  return {
    themes: {
      title: t`Profile themes`,
      count: <Trans><N value={SUPPORTER_PROFILE_THEMES.length} /> themes, or your own</Trans>,
      body: t`Your profile gets a moving background, and the site's colours change to match it.`,
      more: <Trans>Or <Link to="/workshop/themes">create a theme of your own</Link>, or wear one another player shared.</Trans>,
    },
    frames: {
      title: t`Avatar frames`,
      count: <Trans><N value={SUPPORTER_AVATAR_FRAMES.length} /> frames, or your own</Trans>,
      body: t`A frame around your avatar on your profile and in maniabot's image replies.`,
      more: <Trans>Or <Link to="/workshop/frames">draw a frame of your own</Link> and submit it for everyone to wear.</Trans>,
    },
    names: {
      title: t`Name styles and fonts`,
      count: <Trans><N value={SUPPORTER_NAME_STYLES.length} /> styles, <N value={SUPPORTER_NAME_FONTS.length} /> fonts</Trans>,
      body: t`Your name in its own style and font, on your profile, in every list it shows up in and in maniabot's image replies.`,
    },
    companions: {
      title: t`Stands`,
      count: <Trans><N value={SHOWCASE_COMPANIONS.length} /> to pick, or your own</Trans>,
      body: t`A small figure that stands in the corner of your profile header. Drag a 3D one to turn it around.`,
    },
    packs: {
      title: t`Packs`,
      count: t`Cases, binders and wrappers`,
      body: <Trans>Keep the cards you own in a 3D case, show your collection as binder pages, and open packs printed on your own wrapper, with your own blade, sparks and sound. And fill <Link to="/packs/collections" search={{ tab: "board" }}>the board</Link> with 3x the cards.</Trans>,
    },
    card: {
      title: t`Your card`,
      count: <Trans><N value={SUPPORTER_FOILS.length} /> foils</Trans>,
      body: t`The foil on every copy of your card, including the ones other players pull from packs, and an image of your own on it if you like.`,
    },
    stats: {
      title: t`Profile stats`,
      count: t`More stats`,
      body: t`Swap any of the four cards under your profile for your ratio, rice / LN split, longest streak, percentile among tracked players, notes hit, strongest skill or the hour you play most.`,
    },
    sharing: {
      title: t`Video share links`,
      count: t`Up to 200 MB`,
      body: t`Press Share video on a replay to get a link that plays it right in Discord chat.`,
    },
    gift: {
      title: t`A week for a friend`,
      count: t`One code per $4`,
      body: t`Every $4 you give, in one payment or several, earns a one-time code that gives someone else a week of supporter. You hold one code at a time, and the next shows up once it is used. A monthly subscription earns an extra code every third month, and the same friend can be gifted again after three months.`,
      more: t`Time past 3 months ahead turns into more codes instead of piling up.`,
    },
    ranks: {
      title: t`Supporter ranks`,
      count: <Trans><N value={SUPPORTER_RANKS.length} /> ranks</Trans>,
      body: t`A badge beside your name that moves up a rank for every month in a row you're a supporter, from Amber all the way to Holo. Monthly subscribers get their rank on fire.`,
      more: t`If it lapses, it starts again at Amber. At $10 a month or more, your rank's tooltip says Gold supporter.`,
    },
  };
}

function PerkShowcase({ id }: { id: SupportPerkId }) {
  switch (id) {
    case "themes": return <ThemesShowcase />;
    case "frames": return <FramesShowcase />;
    case "names": return <NamesShowcase />;
    case "companions": return <CompanionsShowcase />;
    case "packs": return <PacksShowcase />;
    case "card": return <CardShowcase />;
    case "stats": return <StatsShowcase />;
    case "sharing": return <ClipShowcase />;
    case "gift": return <GiftShowcase />;
    case "ranks": return <SupporterRankShowcase />;
  }
}

export function SupportPerkWall({ open, onOpen }: { open: SupportPerkId | null; onOpen: (id: SupportPerkId | null) => void }) {
  const text = usePerkText();
  const shown = open ? text[open] : null;
  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {SUPPORT_PERK_IDS.map((id) => (
          <button
            key={id}
            id={id}
            type="button"
            aria-haspopup="dialog"
            onClick={() => onOpen(id)}
            className={`flex scroll-mt-[84px] cursor-pointer flex-col overflow-hidden rounded-xl bg-osu-b4 text-left transition-colors hover:bg-osu-b3 ${WIDE.has(id) ? "col-span-2" : ""}`}
          >
            <span className="block h-[150px] w-full overflow-hidden bg-osu-b6/60" aria-hidden="true"><PerkArt id={id} /></span>
            <span className="block w-full px-4 py-3">
              <span className="block text-[15.5px] font-bold text-white">{text[id].title}</span>
              <span className="block truncate text-[13px] text-osu-f1">{text[id].count}</span>
            </span>
          </button>
        ))}
      </div>
      <SupportWindow open={open !== null} onClose={() => onOpen(null)} title={shown?.title ?? ""} width="max-w-[920px]">
        {open && shown ? (
          <div className="pb-3">
            <div className="mb-5 max-w-[640px] space-y-1 text-[14.5px] leading-relaxed text-osu-l2 [&_a]:font-semibold [&_a]:text-osu-pink-light hover:[&_a]:underline">
              <p>{shown.body}</p>
              {shown.more ? <p>{shown.more}</p> : null}
            </div>
            <PerkShowcase id={open} />
          </div>
        ) : null}
      </SupportWindow>
    </>
  );
}

const TILE_THEMES = ["synthwave", "treasure", "sakurarealm", "matsuri", "reef", "worldedge", "arcade", "castle", "islands", "clockwork", "vaporwave", "wisteria"] as const;
const TILE_THEME_MS = 2200;
const TILE_FRAMES = ["crown", "sakura", "wings-pink-3", "crt-monitor"] as const;
const TILE_NAMES = [["inferno", null], ["neon", "monoton"], ["sticker", "luckiest"], ["holo", "unbounded"]] as const;
const TILE_STANDS = (["plush-teto", "makiba-chubby", "blob-pink", "maneki-neko", "fumo-koishi"] satisfies BuiltInCompanionId[]).flatMap((id) => SHOWCASE_COMPANIONS.filter((companion) => companion.id === id));
const ROW = "flex h-full items-center justify-center gap-3";

/* One picture of the themes tile. The next theme fades in over the one before
   it, once its picture is ready to draw. */
function FadingTheme({ theme, className }: { theme: SupporterProfileThemeId; className: string }) {
  const [layers, setLayers] = useState<SupporterProfileThemeId[]>([theme]);
  useEffect(() => {
    let cancelled = false;
    const next = new Image();
    next.src = profileThemeThumb(theme);
    void next.decode().catch(() => undefined).then(() => {
      if (!cancelled) setLayers((now) => (now[now.length - 1] === theme ? now : [now[now.length - 1], theme]));
    });
    return () => {
      cancelled = true;
    };
  }, [theme]);
  return (
    <div className={`relative overflow-hidden ${className}`}>
      {layers.map((layer, i) => <ProfileThemeSwatch key={layer} theme={layer} still className={`absolute inset-0 h-full w-full ${i > 0 ? "sm-fade" : ""}`} />)}
    </div>
  );
}

/** The themes tile: three at a time, one of them moving on every couple of seconds. */
function ThemeTiles() {
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = setInterval(() => setTurn((value) => (value + 1) % (TILE_THEMES.length * 3)), TILE_THEME_MS);
    return () => clearInterval(timer);
  }, []);
  return (
    <div className="grid h-full grid-cols-3 grid-rows-2 gap-1">
      {[0, 1, 2].map((i) => {
        // each starts four themes on from the last, so no two ever show the same one
        const moved = Math.floor((turn + 2 - i) / 3);
        return <FadingTheme key={i} theme={TILE_THEMES[(i * 4 + moved) % TILE_THEMES.length]} className={i === 0 ? "col-span-2 row-span-2" : ""} />;
      })}
    </div>
  );
}

/* A small still of each perk. */
function PerkArt({ id }: { id: SupportPerkId }) {
  const { t } = useLingui();
  const you = useShowcaseViewer();
  switch (id) {
    case "themes":
      return <ThemeTiles />;
    case "frames":
      return (
        <div className={ROW}>
          {TILE_FRAMES.map((frame, i) => <span key={frame} className={i > 2 ? "max-sm:hidden" : ""}><FrameThumb frame={frame} avatar={you.avatar} size={104} /></span>)}
        </div>
      );
    case "names":
      return (
        <div className="grid h-full grid-cols-2 place-items-center px-4 py-3">
          {TILE_NAMES.map(([style, font]) => <SupporterStyledName key={style} nameStyle={style} nameFont={font} name={you.name} live={false} className="px-2 py-[0.2em] text-[28px] font-black leading-none text-white" />)}
        </div>
      );
    case "companions":
      return (
        <div className={ROW}>
          {TILE_STANDS.map((companion, i) => <span key={companion.id} className={i > 3 ? "max-sm:hidden" : ""}><CompanionThumb companion={{ builtIn: companion }} className="block h-[92px] w-[64px]" /></span>)}
        </div>
      );
    case "packs":
      return (
        <div className={ROW}>
          <SleeveCard sleeve="toploader" className="h-[112px] w-[80px] max-sm:hidden" />
          <SleeveCard sleeve="slab" className="h-[112px] w-[70px] sm:w-[80px]" />
          <BinderBook binder="holo" className="h-[112px] w-[86px]" />
          <BinderBook binder="leather" className="h-[112px] w-[86px]" />
          <span className="max-sm:hidden"><BinderBook binder="denim" className="h-[112px] w-[86px]" /></span>
        </div>
      );
    case "card":
      return (
        <div className={ROW}>
          {SUPPORTER_FOILS.slice(0, 3).map((foil, i) => (
            <span key={foil} className={i > 1 ? "max-sm:hidden" : ""} style={{ transform: `rotate(${(i - 1) * 8}deg)` }}><FoilCard foil={foil} still className="h-[112px] w-[80px] max-sm:h-[88px] max-sm:w-[63px] sm:max-lg:w-[70px]" /></span>
          ))}
        </div>
      );
    case "stats":
      return (
        <div className="flex h-full flex-col justify-center px-6 max-sm:px-4">
          <p className="text-[34px] font-black max-sm:text-[26px] leading-none text-white">41 <span className="text-[14px] font-semibold text-osu-l2">{t`day streak`}</span></p>
          <p className="mt-3 text-[34px] font-black max-sm:text-[26px] leading-none text-white">14.2M <span className="text-[14px] font-semibold text-osu-l2">{t`notes hit`}</span></p>
        </div>
      );
    case "sharing":
      return <img src="/images/support/share-clip.jpg" alt="" className="h-full w-full object-cover" />;
    case "gift":
      return (
        <div className={ROW}>
          <span className="flex -rotate-3 rounded-xl bg-osu-pink px-5 py-4 text-white max-sm:px-3.5">
            <b className="text-[40px] font-black leading-none">7</b>
            <span className="ml-3 max-w-[72px] self-center text-[14px] font-bold leading-tight">{t`days for a friend`}</span>
          </span>
        </div>
      );
    case "ranks":
      return <div className="flex h-full items-center justify-center gap-1.5 px-4">{SUPPORTER_RANKS.map((rank) => <SupporterRankIcon key={rank.id} rank={rank} className="h-auto w-full max-w-[44px]" />)}</div>;
  }
}

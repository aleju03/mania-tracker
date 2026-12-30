import { Suspense, useEffect, useRef, useState } from "react";
import { createFileRoute, Link, useLocation } from "@tanstack/react-router";
import { msg } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";

import { PageHeader } from "../components/layout/PageHeader";
import { SupportPayBar, SupportPayCard, SupportPayWindow, useSupportPay } from "../components/supporter/SupportPay";
import { SupportPerkWall, supportPerkFromHash, type SupportPerkId } from "../components/supporter/SupportPerks";
import { HeroStage } from "../components/supporter/SupportShowcase";
import { useAuth } from "../lib/auth-context";
import { prewarmGlPool, trimGlPool } from "../lib/gl-pool";
import { getI18n } from "../lib/i18n";

/* What supporting is and what it brings, for anyone: a whole look and the way
   to pay first, then every perk as a tile that opens on the real thing. Paying
   happens in a window over the page (SupportPay.tsx). /supporter is where a
   supporter sets it up. */

export const Route = createFileRoute("/support")({
  head: ({ match }) => {
    const i18n = getI18n(match.context.locale);
    return {
      meta: [
        { title: i18n._(msg`Support`) },
        { name: "description", content: i18n._(msg`Supporting pays for the servers. Supporters get profile themes, avatar frames, name styles, stands, card foils, packs cosmetics, extra profile stats, video share links and DMs from the Discord bot.`) },
      ],
    };
  },
  component: SupportPage,
});

/* Every WebGL canvas the page's pictures will draw on, made in one go before
   any of them has compiled a shader (gl-pool.ts): the look at the top, and
   the names, the stand or the gift ticket of whichever perk is open (scene),
   and the one each that draws the backdrops, the rank fire and the foils. A
   signed-in visitor's own card gets one more. Made one at a time as each
   picture was needed, every one of them froze the page for a moment. */
const SUPPORT_CANVASES = { backdrop: 1, scene: 10, fire: 1, foil: 1 } as const;
function prewarmSupportCanvases(signedIn = false) {
  if (typeof window !== "undefined") prewarmGlPool(signedIn ? { ...SUPPORT_CANVASES, card: 1 } : SUPPORT_CANVASES);
}
// on a full load: as soon as the page's code runs, before anything draws
prewarmSupportCanvases();

function SupportPage() {
  const { t } = useLingui();
  const pay = useSupportPay();
  const payCard = useRef<HTMLDivElement>(null);
  const [perk, setPerk] = useState<SupportPerkId | null>(null);
  // a link to one perk (/support#frames) opens it
  const hash = useLocation({ select: (location) => location.hash });
  useEffect(() => {
    const linked = supportPerkFromHash(hash || window.location.hash);
    if (linked) setPerk(linked);
  }, [hash]);
  // coming here from another page: topped up before the pictures mount (their
  // effects run before this page's own would), and let go again on leaving
  const signedIn = useAuth().viewer != null;
  useState(() => prewarmSupportCanvases(signedIn));
  // a visitor whose sign-in is only known after the page has drawn
  useEffect(() => {
    if (signedIn) prewarmSupportCanvases(true);
  }, [signedIn]);
  useEffect(() => () => trimGlPool(), []);

  return (
    <div className="flex-1">
      <PageHeader iconSrc="/images/icons/supporter-gem.svg" title={t`support`} />
      <div className="overflow-x-clip bg-osu-b5">
        <div className="mx-auto max-w-[1200px] px-3 pb-24 pt-6 sm:px-5 sm:pt-8 lg:pb-14">
          <div className="grid items-start gap-x-10 gap-y-7 lg:grid-cols-[minmax(0,1fr)_350px]">
            <div className="min-w-0">
              <h1 className="text-[30px] font-black leading-tight text-white sm:text-[36px]">{t`Become a supporter`}</h1>
              <p className="mt-2 max-w-[640px] text-[15px] leading-relaxed text-osu-l2 [&_a]:font-semibold [&_a]:text-osu-pink-light hover:[&_a]:underline">
                {t`Supporting keeps the servers running and new features coming. $4 gets you a month of everything here.`}{" "}
                <Link to="/supporter">{t`Try it all on`}</Link>
              </p>
              <div className="mt-6">
                <Suspense fallback={null}>
                  <HeroStage />
                </Suspense>
              </div>
            </div>
            <SupportPayCard pay={pay} cardRef={payCard} />
          </div>

          <div className="mt-8">
            <SupportPerkWall open={perk} onOpen={setPerk} />
          </div>

          <section id="bot-dms" className="mt-9 flex max-w-[680px] scroll-mt-[96px] gap-3.5 px-1">
            <img src="/images/discord/bot-avatar.png" alt="" className="mt-0.5 h-9 w-9 shrink-0 rounded-full" />
            <div>
              <h2 className="text-[15.5px] font-bold text-white">{t`DMs from the bot`}</h2>
              <p className="mt-1 text-[14px] leading-relaxed text-osu-l2 [&_a]:font-semibold [&_a]:text-osu-pink-light hover:[&_a]:underline">
                {t`Link Discord and pick which ones maniabot sends you: when someone pulls your card, a player you follow sets a top play, a new farm map at your level gets ranked or you get sniped, and a recap of your week.`}{" "}
                <Trans>Turn them on from the <Link to="/discord">Discord bot page</Link>.</Trans>
              </p>
            </div>
          </section>
        </div>
      </div>
      <SupportPayBar pay={pay} cardRef={payCard} />
      <SupportPayWindow pay={pay} />
    </div>
  );
}

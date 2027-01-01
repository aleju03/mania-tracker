import { useEffect, useState, type ReactNode } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { msg } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";

import { PageHeader } from "../components/layout/PageHeader";
import { FramedAvatar, FramePreviewModal } from "../components/supporter/FramePreviewModal";
import { GalleryThemeModal } from "../components/supporter/GalleryThemeModal";
import { ProfileThemeBackdrop, profileThemeThumb } from "../components/supporter/ProfileThemeBackdrop";
import { NewThemeChooser } from "../components/supporter/themes/NewThemeChooser";
import { avatarImageSrc } from "../components/ui/Avatar";
import { useAuth } from "../lib/auth-context";
import { hideBrokenImage } from "../lib/custom-themes";
import { getI18n } from "../lib/i18n";
import { fetchLiveWorkshopFrames } from "../lib/live-backend";
import { fetchCustomThemeGallery, type CustomThemeSummary } from "../lib/supporter-custom-themes";
import type { SupporterProfileThemeId } from "../lib/supporter-profile-themes";
import type { SubmittedFrame } from "../lib/workshop-frames";
import { useShownNames } from "../components/ui/UsernameText";

/* The workshop as a storefront: a rail of where to go, a featured slide
   rotating through what players made, then every frame and theme they made on
   two tabs (?show=themes opens the second), each opening over the page, and
   the two makers at the end. */
export const Route = createFileRoute("/workshop/")({
  validateSearch: (search: Record<string, unknown>): { show?: "themes" } => (search.show === "themes" ? { show: "themes" } : {}),
  head: ({ match }) => {
    const i18n = getI18n(match.context.locale);
    if (match.search.show === "themes") return { meta: [{ title: i18n._(msg`Theme gallery`) }, { name: "description", content: i18n._(msg`Profile themes made by players.`) }] };
    return { meta: [{ title: i18n._(msg`Workshop`) }, { name: "robots", content: "noindex, nofollow" }] };
  },
  component: WorkshopPage,
});

const SLIDE_MS = 6500;
/* Frames come all at once and are drawn a batch at a time; themes come in the backend's pages (GALLERY_PAGE). */
const FRAME_BATCH = 20;
const THEME_PAGE = 60;
type ThemeSort = "worn" | "new";
/* Built-in theme pictures the frame tiles stand on, so a shelf isn't one flat colour. */
const BACKDROPS: SupporterProfileThemeId[] = ["synthwave", "inferno", "sakura", "cosmos", "koi", "noir", "aurora", "blackhole", "vaporwave", "frost"];
const backdropTheme = (index: number) => BACKDROPS[index % BACKDROPS.length];
// versioned like every theme thumb: the service worker keeps an unversioned one forever
const backdrop = (index: number) => profileThemeThumb(backdropTheme(index));

/* What a slide stands on: a gallery theme's still, or one of the site's themes
   played live (their thumbnails are too small to stretch across the slide). */
type Backdrop = { image: string } | { live: SupporterProfileThemeId };
type Slide =
  | { kind: "frame"; frame: SubmittedFrame; backdrop: Backdrop }
  | { kind: "theme"; theme: CustomThemeSummary; backdrop: Backdrop };
const LIVE_BACKDROPS: SupporterProfileThemeId[] = ["vaporwave", "synthwave", "sakura", "aurora"];

function WorkshopPage() {
  const { t } = useLingui();
  const viewer = useAuth().viewer;
  const avatar = viewer ? avatarImageSrc(viewer.avatarUrl, viewer.id) : undefined;
  const [frames, setFrames] = useState<SubmittedFrame[] | null>(null);
  const [themes, setThemes] = useState<CustomThemeSummary[] | null>(null);
  const [openFrame, setOpenFrame] = useState<{ frame: SubmittedFrame; theme: SupporterProfileThemeId } | null>(null);
  const [openTheme, setOpenTheme] = useState<{ theme: CustomThemeSummary } | null>(null);
  const [removed, setRemoved] = useState<ReadonlySet<number>>(new Set());

  useEffect(() => {
    let alive = true;
    fetchLiveWorkshopFrames().then((list) => alive && setFrames(list)).catch(() => alive && setFrames([]));
    fetchCustomThemeGallery("worn").then((list) => alive && setThemes(list)).catch(() => alive && setThemes([]));
    return () => {
      alive = false;
    };
  }, []);

  // the newest frames and the most worn themes take turns on the featured slide
  const slides: Slide[] = [];
  const shownThemes = (themes ?? []).filter((theme) => theme.stillUrl && !removed.has(theme.id));
  for (let i = 0; i < 4; i++) {
    const frame = frames?.[i];
    const still = shownThemes[i]?.stillUrl;
    if (frame) slides.push({ kind: "frame", frame, backdrop: still ? { image: still } : { live: LIVE_BACKDROPS[i % LIVE_BACKDROPS.length] } });
    const theme = shownThemes[i];
    if (theme?.stillUrl) slides.push({ kind: "theme", theme, backdrop: { image: theme.stillUrl } });
  }

  return (
    <div className="min-h-[80vh] bg-osu-b5">
      <PageHeader
        iconSrc="/images/icons/workshop.svg"
        title={t`workshop`}
        right={<Link to="/supporter" className="text-[12px] font-semibold text-osu-f1 hover:text-white">{t`Your look`}</Link>}
      />
      <div className="mx-auto grid max-w-[1180px] gap-7 px-4 py-6 sm:px-5 md:grid-cols-[190px_minmax(0,1fr)]">
        <Rail />
        <div className="min-w-0 space-y-9">
          {frames === null || themes === null ? (
            <div className="h-[300px] animate-pulse rounded-2xl bg-osu-b6" />
          ) : slides.length > 0 ? (
            <Featured slides={slides} avatar={avatar} onFrame={(frame) => setOpenFrame({ frame, theme: backdropTheme(frames.indexOf(frame)) })} onTheme={(theme) => setOpenTheme({ theme })} />
          ) : (
            <EmptyHero avatar={avatar} />
          )}

          {/* tall enough that a short tab doesn't pull the page up under the pointer */}
          <div className="min-h-screen space-y-9">
            <Browse
              frames={frames}
              worn={themes}
              removed={removed}
              avatar={avatar}
              onFrame={(frame, theme) => setOpenFrame({ frame, theme })}
              onTheme={(theme) => setOpenTheme({ theme })}
            />

            <section>
              <h2 className="mb-3 text-[17px] font-semibold text-white">{t`Make your own`}</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                <MakeTile to="frames" title={t`Make a frame`} body={t`Draw it in the editor or on the template, add a loop if you like.`} art={<FramedAvatar frame="pencil-boil" avatar={avatar} size={46} />} />
                <MakeTile to="themes" title={t`Make a theme`} body={t`Stack layers, or write the shader.`} art={<img src={backdrop(9)} alt="" className="h-[58px] w-[104px] rounded-lg object-cover" />} />
              </div>
            </section>
          </div>
        </div>
      </div>
      {openFrame ? <FramePreviewModal frame={openFrame.frame} theme={openFrame.theme} avatar={avatar} onClose={() => setOpenFrame(null)} /> : null}
      {openTheme ? (
        <GalleryThemeModal
          summary={openTheme.theme}
          onClose={() => setOpenTheme(null)}
          onDeleted={() => {
            setRemoved((ids) => new Set(ids).add(openTheme.theme.id));
            setOpenTheme(null);
          }}
        />
      ) : null}
    </div>
  );
}

/* Everything players made, frames on one tab and themes on the other. The tabs
   sit first in their row, so neither the sort nor a wrap ever moves them. */
function Browse({ frames, worn, removed, avatar, onFrame, onTheme }: {
  frames: SubmittedFrame[] | null;
  worn: CustomThemeSummary[] | null;
  removed: ReadonlySet<number>;
  avatar: string | undefined;
  onFrame: (frame: SubmittedFrame, theme: SupporterProfileThemeId) => void;
  onTheme: (theme: CustomThemeSummary) => void;
}) {
  const shown = useShownNames();
  const { t } = useLingui();
  const tab = Route.useSearch().show ?? "frames";
  const [frameCount, setFrameCount] = useState(FRAME_BATCH);
  const [sort, setSort] = useState<ThemeSort>("worn");
  const [newest, setNewest] = useState<CustomThemeSummary[] | null>(null);
  const [extra, setExtra] = useState<Record<ThemeSort, CustomThemeSummary[]>>({ worn: [], new: [] });
  const [ended, setEnded] = useState<Record<ThemeSort, boolean>>({ worn: false, new: false });
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (sort !== "new" || newest) return;
    let alive = true;
    fetchCustomThemeGallery("new").then((list) => alive && setNewest(list)).catch(() => alive && setNewest([]));
    return () => {
      alive = false;
    };
  }, [sort, newest]);

  const first = sort === "worn" ? worn : newest;
  const loaded = first ? [...first, ...extra[sort]] : null;
  // a theme that changed place between two pages can come twice
  const themes = loaded?.filter((theme, index) => !removed.has(theme.id) && loaded.findIndex((other) => other.id === theme.id) === index) ?? null;
  const moreThemes = loaded !== null && loaded.length > 0 && loaded.length % THEME_PAGE === 0 && !ended[sort];
  const loadMoreThemes = async () => {
    if (!loaded) return;
    setLoading(true);
    try {
      const next = await fetchCustomThemeGallery(sort, loaded.length);
      setExtra((prev) => ({ ...prev, [sort]: [...prev[sort], ...next] }));
      if (next.length < THEME_PAGE) setEnded((prev) => ({ ...prev, [sort]: true }));
    } catch {
      // the button stays, to try again
    } finally {
      setLoading(false);
    }
  };

  const tabClass = (on: boolean) => `inline-flex h-9 items-baseline gap-1.5 border-b-2 text-[17px] font-semibold transition-colors ${on ? "border-osu-pink text-white" : "border-transparent text-osu-f1 hover:text-white"}`;
  return (
    <section>
      <div className="mb-4 flex min-h-9 flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex gap-5">
          <Link to="/workshop" search={{}} replace resetScroll={false} aria-current={tab === "frames" ? "page" : undefined} className={tabClass(tab === "frames")}>
            {t`Frames`}{frames?.length ? <span className="text-[13px] text-osu-f1">{frames.length}</span> : null}
          </Link>
          <Link to="/workshop" search={{ show: "themes" }} replace resetScroll={false} aria-current={tab === "themes" ? "page" : undefined} className={tabClass(tab === "themes")}>
            {t`Themes`}{worn?.length && worn.length < THEME_PAGE ? <span className="text-[13px] text-osu-f1">{worn.filter((theme) => !removed.has(theme.id)).length}</span> : null}
          </Link>
        </div>
        {tab === "themes" ? (
          <div className="flex items-center gap-1.5">
            {(["worn", "new"] as const).map((id) => (
              <button
                key={id}
                type="button"
                aria-pressed={sort === id}
                onClick={() => setSort(id)}
                className={`h-7 cursor-pointer rounded-full px-3 text-[11.5px] font-semibold transition-colors ${sort === id ? "bg-osu-pink/20 text-osu-pink-light" : "bg-osu-b4 text-osu-f1 hover:text-white"}`}
              >
                {id === "new" ? t`Newest` : t`Most worn`}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {tab === "frames" ? (
        frames === null ? <Loading /> : frames.length === 0 ? <Empty>{t`Nobody has shared a frame yet.`}</Empty> : (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {frames.slice(0, frameCount).map((frame, index) => (
                <button key={frame.id} type="button" onClick={() => onFrame(frame, backdropTheme(index))} className="cursor-pointer overflow-hidden rounded-xl bg-osu-b4 text-left transition hover:brightness-110">
                  <div className="grid h-[150px] place-items-center bg-cover bg-center" style={{ backgroundImage: `url(${backdrop(index)})` }}>
                    <FramedAvatar frame={frame.id} avatar={avatar} size={72} />
                  </div>
                  <Caption name={frame.name} by={shown(frame.submittedBy.id, frame.submittedBy.username)} />
                </button>
              ))}
            </div>
            {frames.length > frameCount ? <ShowMore onClick={() => setFrameCount((count) => count + FRAME_BATCH)} /> : null}
          </>
        )
      ) : themes === null ? <Loading /> : themes.length === 0 ? <Empty>{t`Nobody has shared a theme yet.`}</Empty> : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
            {themes.map((theme) => (
              <button key={theme.id} type="button" onClick={() => onTheme(theme)} className="cursor-pointer overflow-hidden rounded-xl bg-osu-b4 text-left transition hover:brightness-110">
                <div className="aspect-video bg-osu-b6" style={theme.look ? { backgroundColor: theme.look.base } : undefined}>
                  {theme.stillUrl ? <img src={theme.stillUrl} alt="" loading="lazy" onError={hideBrokenImage} className="block h-full w-full object-cover" /> : null}
                </div>
                <Caption name={theme.name} by={shown(theme.author.id, theme.author.username)} extra={theme.wearers > 0 ? (theme.wearers === 1 ? t`1 using it` : t`${theme.wearers} using it`) : null} />
              </button>
            ))}
          </div>
          {moreThemes ? <ShowMore disabled={loading} onClick={() => void loadMoreThemes()} /> : null}
        </>
      )}
    </section>
  );
}

function ShowMore({ onClick, disabled = false }: { onClick: () => void; disabled?: boolean }) {
  const { t } = useLingui();
  return (
    <div className="mt-5 text-center">
      <button type="button" disabled={disabled} onClick={onClick} className="h-10 cursor-pointer rounded-full bg-osu-b4 px-6 text-[13px] font-semibold text-white transition-colors hover:bg-osu-b3 disabled:cursor-default disabled:opacity-60">{t`Show more`}</button>
    </div>
  );
}

function Loading() {
  const { t } = useLingui();
  return <p className="py-10 text-center text-[12.5px] text-osu-f1">{t`Loading...`}</p>;
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="py-12 text-center text-[13px] text-osu-l2">{children}</p>;
}

/* The makers and the viewer's own work; browsing is the page itself. */
function Rail() {
  const { t } = useLingui();
  const item = "flex items-center rounded-lg px-2.5 py-2 text-[13.5px] font-semibold text-osu-l2 transition-colors hover:bg-osu-b4/60 hover:text-white";
  const heading = "px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wide text-osu-f1";
  return (
    // On a phone it is one scrolling row: nothing shrinks or wraps, or one
    // squeezed label goes to three lines and every tab stretches to its height.
    <nav className="scrollbar-hide max-md:-mx-1 max-md:flex max-md:items-center max-md:gap-1 max-md:overflow-x-auto max-md:whitespace-nowrap max-md:[&>*]:shrink-0 md:sticky md:top-[76px] md:self-start">
      <div className={`${heading} pt-0 max-md:hidden`}>{t`Make`}</div>
      <Link to="/workshop/frames/editor" className={`${item} max-md:shrink-0`}>{t`Make a frame`}</Link>
      <NewThemeChooser trigger={(toggle) => <button type="button" onClick={toggle} className={`${item} w-full cursor-pointer text-left max-md:shrink-0`}>{t`Make a theme`}</button>} />
      <div className={`${heading} pt-4 max-md:hidden`}>{t`Yours`}</div>
      <Link to="/workshop/frames" className={`${item} max-md:shrink-0`}>{t`Your frames`}</Link>
      <Link to="/workshop/themes" className={`${item} max-md:shrink-0`}>{t`Your themes`}</Link>
      <Link to="/workshop/themes/spec" className={`${item} max-md:shrink-0`}>{t`Theme spec`}</Link>
    </nav>
  );
}

/* The featured slide: one player-made frame or theme at a time, the viewer wearing it. */
function Featured({ slides, avatar, onFrame, onTheme }: {
  slides: Slide[];
  avatar: string | undefined;
  onFrame: (frame: SubmittedFrame) => void;
  onTheme: (theme: CustomThemeSummary) => void;
}) {
  const shown = useShownNames();
  const { t } = useLingui();
  const reduced = useReducedMotion();
  const [at, setAt] = useState(0);
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (reduced || held || slides.length < 2) return;
    const timer = setTimeout(() => setAt((n) => (n + 1) % slides.length), SLIDE_MS);
    return () => clearTimeout(timer);
  }, [at, held, reduced, slides.length]);
  const slide = slides[at % slides.length];
  return (
    <div className="relative h-[clamp(260px,34vw,330px)] overflow-hidden rounded-2xl bg-osu-b6" onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)}>
      <AnimatePresence initial={false}>
        <motion.div
          key={at}
          className="absolute inset-0 flex items-center"
          initial={reduced ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={reduced ? undefined : { opacity: 0 }}
          transition={{ duration: 0.5 }}
        >
          <SlideBackdrop backdrop={slide.backdrop} />
          <div className="absolute inset-0 bg-[linear-gradient(90deg,rgba(13,10,18,0.92)_0%,rgba(13,10,18,0.55)_45%,transparent_78%)]" />
          <div className="relative min-w-0 max-w-[380px] px-6 sm:px-12">
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-osu-pink-light">{slide.kind === "frame" ? t`Featured frame` : t`Featured theme`}</p>
            <h2 className="mt-2 text-[26px] font-bold leading-tight text-white sm:text-[32px]">{slide.kind === "frame" ? slide.frame.name : slide.theme.name}</h2>
            <p className="mt-1 text-[13px] text-white/70">{t`by ${slide.kind === "frame" ? shown(slide.frame.submittedBy.id, slide.frame.submittedBy.username) : shown(slide.theme.author.id, slide.theme.author.username)}`}</p>
            <div className="mt-5 flex flex-wrap gap-2">
              <button type="button" onClick={() => slide.kind === "frame" ? onFrame(slide.frame) : onTheme(slide.theme)} className="inline-flex h-10 cursor-pointer items-center rounded-full bg-osu-pink px-5 text-[13.5px] font-semibold text-white transition hover:brightness-110">{t`Try it on`}</button>
              {slide.kind === "theme" ? (
                <Link to="/workshop/themes/$themeId" params={{ themeId: "new" }} search={{ remix: slide.theme.id }} className="inline-flex h-10 items-center rounded-full bg-black/40 px-5 text-[13.5px] font-semibold text-white transition-colors hover:bg-black/60">{t`Remix it`}</Link>
              ) : null}
            </div>
          </div>
          {slide.kind === "frame" ? (
            <>
              <div className="relative ml-auto mr-7 shrink-0 sm:hidden">
                <FramedAvatar frame={slide.frame.id} avatar={avatar} size={92} />
              </div>
              <div className="relative ml-auto mr-10 hidden sm:block lg:mr-20">
                <FramedAvatar frame={slide.frame.id} avatar={avatar} size={150} live />
              </div>
            </>
          ) : null}
        </motion.div>
      </AnimatePresence>
      {slides.length > 1 ? (
        <div className="absolute bottom-4 left-6 flex gap-1.5 sm:left-12">
          {slides.map((_, index) => (
            <button
              key={index}
              type="button"
              aria-label={t`Slide ${index + 1}`}
              onClick={() => setAt(index)}
              className={`h-1 w-6 cursor-pointer rounded-full transition-colors ${index === at % slides.length ? "bg-white" : "bg-white/30 hover:bg-white/60"}`}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

/* Before anyone has made anything: the frame maker's invitation in the featured spot. */
function EmptyHero({ avatar }: { avatar: string | undefined }) {
  const { t } = useLingui();
  return (
    <div className="relative flex h-[clamp(260px,34vw,330px)] items-center overflow-hidden rounded-2xl bg-osu-b6">
      <SlideBackdrop backdrop={{ live: "vaporwave" }} />
      <div className="absolute inset-0 bg-[linear-gradient(90deg,rgba(13,10,18,0.92)_0%,rgba(13,10,18,0.5)_50%,transparent_80%)]" />
      <div className="relative max-w-[400px] px-6 sm:px-12">
        <h2 className="text-[28px] font-bold leading-tight text-white">{t`Nothing here yet`}</h2>
        <p className="mt-2 text-[13px] text-white/70">{t`The first frame players make goes up here.`}</p>
        <Link to="/workshop/frames/editor" className="mt-5 inline-flex h-10 items-center rounded-full bg-osu-pink px-5 text-[13.5px] font-semibold text-white transition hover:brightness-110">{t`Make a frame`}</Link>
      </div>
      <div className="relative ml-auto mr-10 hidden sm:block lg:mr-20">
        <FramedAvatar frame="crown-sketch-gold" avatar={avatar} size={150} live />
      </div>
    </div>
  );
}

function SlideBackdrop({ backdrop }: { backdrop: Backdrop }) {
  return "image" in backdrop
    ? <img src={backdrop.image} alt="" className="absolute inset-0 h-full w-full object-cover" onError={hideBrokenImage} />
    : <ProfileThemeBackdrop theme={backdrop.live} maxPixels={500_000} className="absolute inset-0" />;
}

function Caption({ name, by, extra = null }: { name: string; by: string; extra?: string | null }) {
  const { t } = useLingui();
  return (
    <div className="min-w-0 px-3 pb-3 pt-2.5">
      <p className="truncate text-[13px] font-semibold text-white">{name}</p>
      <p className="truncate text-[11.5px] text-osu-f1">{t`by ${by}`}{extra ? <><span className="mx-1.5 inline-block h-2.5 w-px bg-osu-f1/40 align-middle" />{extra}</> : null}</p>
    </div>
  );
}

function MakeTile({ to, title, body, art }: { to: "frames" | "themes"; title: string; body: string; art: ReactNode }) {
  const inner = (
    <>
      <span className="grid shrink-0 place-items-center">{art}</span>
      <span className="min-w-0">
        <span className="block text-[15px] font-semibold text-white">{title}</span>
        <span className="block text-[12.5px] text-osu-f1">{body}</span>
      </span>
    </>
  );
  const className = "flex items-center gap-5 rounded-xl border-[1.5px] border-dashed border-osu-pink/40 bg-osu-b4 px-5 py-4 transition hover:border-osu-pink/70 hover:brightness-110";
  // a theme starts from layers or from code, so its tile asks which
  return to === "frames"
    ? <Link to="/workshop/frames/editor" className={className}>{inner}</Link>
    : <NewThemeChooser trigger={(toggle) => <button type="button" onClick={toggle} className={`${className} h-full w-full cursor-pointer text-left`}>{inner}</button>} />;
}

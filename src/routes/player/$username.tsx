import { ProfilePreviewBar, useSupporterProfilePreview } from "#/components/supporter/ProfilePreviewBar";
import { createFileRoute, useLocation } from "@tanstack/react-router";
import { useEffect } from "react";
import { useAuth } from "../../lib/auth-context";
import { useViewerIsSupporter } from "../../lib/viewer-supporter";
import type { PlayerTab } from "../../lib/player-tabs";
import { buildPlayerRouteHead, loadPlayerRouteData, normalizePlayerTab, playerHeadDisplayName } from "../../lib/player-route";
import { PlayerProfilePage } from "../../components/player/PlayerProfilePage";

function getPlayerTabFromPathname(pathname: string): PlayerTab {
  const tabSlug = pathname.split("/").filter(Boolean)[2];
  if (tabSlug === "recent") return "recent";
  if (tabSlug === "first-places") return "firsts";
  if (tabSlug === "about") return "about";
  if (tabSlug === "maniacard") return "card";
  if (tabSlug === "skills") return "skills";
  if (tabSlug === "activity") return normalizePlayerTab("activity");
  return "best";
}

function readLegacyShowCountryFlag(searchStr: string): boolean {
  const value = new URLSearchParams(searchStr).get("showCountry");
  return value === "true" || value === "1";
}

function hasLegacyShowCountryParam(searchStr: string): boolean {
  return new URLSearchParams(searchStr).has("showCountry");
}

export const Route = createFileRoute("/player/$username")({
  loader: async ({ params }) => loadPlayerRouteData(params.username),
  head: ({ params, match, loaderData }) =>
    buildPlayerRouteHead({ username: params.username, displayName: playerHeadDisplayName(loaderData), origin: match.context.origin }),
  component: PlayerDefaultRoute,
});

function PlayerDefaultRoute() {
  const { username } = Route.useParams();
  const loaderData = Route.useLoaderData();
  const location = useLocation();
  // the viewer's own profile can wear what they tried on at /supporter
  const viewer = useAuth().viewer;
  const viewerIsSupporter = useViewerIsSupporter(viewer?.id);
  const loadedUser = loaderData?.cachedSnapshot?.user;
  const ownProfile = !!viewer && (loadedUser ? loadedUser.id === viewer.id : viewer.username.toLowerCase() === username.toLowerCase());
  const preview = useSupporterProfilePreview(ownProfile && viewer ? viewer.id : null);
  const legacyShowCountryFlag = readLegacyShowCountryFlag(location.searchStr);
  const hasLegacyShowCountry = hasLegacyShowCountryParam(location.searchStr);

  useEffect(() => {
    if (!hasLegacyShowCountry || typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    params.delete("showCountry");
    const nextSearch = params.toString();
    const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}${window.location.hash}`;
    window.history.replaceState(
      {
        ...window.history.state,
        ...(legacyShowCountryFlag ? { showPlayerCountryFlag: true } : {}),
      },
      "",
      nextUrl,
    );
  }, [hasLegacyShowCountry, legacyShowCountryFlag]);

  return (
    <>
      <PlayerProfilePage
        key={preview.remountKey}
        username={username}
        loaderData={loaderData}
        initialTab={getPlayerTabFromPathname(location.pathname)}
        showCountryFlag={location.state.showPlayerCountryFlag === true || legacyShowCountryFlag}
      />
      {preview.previewing ? <ProfilePreviewBar supporter={viewerIsSupporter} onEnd={preview.end} /> : null}
    </>
  );
}

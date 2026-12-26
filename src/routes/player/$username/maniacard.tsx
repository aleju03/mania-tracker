import { createFileRoute } from "@tanstack/react-router";
import { buildPlayerRouteHead, playerHeadDisplayName } from "../../../lib/player-route";

const TAB = "card";

export const Route = createFileRoute("/player/$username/maniacard")({
  head: ({ params, match, matches }) => buildPlayerRouteHead({ username: params.username, displayName: playerHeadDisplayName(matches), origin: match.context.origin, tab: TAB }),
});

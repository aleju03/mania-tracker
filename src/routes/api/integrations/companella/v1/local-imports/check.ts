import { createFileRoute } from "@tanstack/react-router";

import { forwardNativeRequest } from "#/lib/companella-integration/proxy-server";

// What the site already knows about plays saved on the player's computer,
// asked before any of them is sent.
export const Route = createFileRoute("/api/integrations/companella/v1/local-imports/check")({
  server: {
    handlers: {
      POST: async ({ request }) => forwardNativeRequest(request, "localImportCheck"),
    },
  },
});

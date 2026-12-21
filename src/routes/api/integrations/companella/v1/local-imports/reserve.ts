import { createFileRoute } from "@tanstack/react-router";

import { forwardNativeRequest } from "#/lib/companella-integration/proxy-server";

// Many saved plays reserved in one call; the answer says which files each needs.
export const Route = createFileRoute("/api/integrations/companella/v1/local-imports/reserve")({
  server: {
    handlers: {
      POST: async ({ request }) => forwardNativeRequest(request, "localImportReserve"),
    },
  },
});

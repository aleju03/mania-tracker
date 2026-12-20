import { createFileRoute } from "@tanstack/react-router";

import { forwardNativeRequest } from "#/lib/companella-integration/proxy-server";

// Where a list of sent plays stands, so an app does not ask for one receipt at a time.
export const Route = createFileRoute("/api/integrations/companella/v1/local-imports/status")({
  server: {
    handlers: {
      POST: async ({ request }) => forwardNativeRequest(request, "localImportStatus"),
    },
  },
});

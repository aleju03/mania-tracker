import { createFileRoute } from "@tanstack/react-router";

import { forwardNativeRequest } from "#/lib/companella-integration/proxy-server";

// The files a bundle asked for, back to back in one upload. Carried as they are.
export const Route = createFileRoute("/api/integrations/companella/v1/local-imports/files")({
  server: {
    handlers: {
      PUT: async ({ request }) => forwardNativeRequest(request, "localImportFiles"),
    },
  },
});

import { createFileRoute, redirect } from "@tanstack/react-router";

// The gallery's own page before it moved onto the workshop page, as its Themes tab.
export const Route = createFileRoute("/workshop/themes/gallery")({
  beforeLoad: () => {
    throw redirect({ to: "/workshop", search: { show: "themes" }, replace: true });
  },
});

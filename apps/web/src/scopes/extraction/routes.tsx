import { lazy } from "react";
import type { RouteObject } from "react-router";

// The screens load when opened, not in the first load; the shell shows «Загрузка…» meanwhile.
// The source text view brings the Markdown library with it.
const SourceTextView = lazy(() =>
  import("./SourceTextView.tsx").then((m) => ({ default: m.SourceTextView })),
);
const TeamSettings = lazy(() =>
  import("./TeamSettings.tsx").then((m) => ({ default: m.TeamSettings })),
);

/** The screens of extraction, drawn inside the Profile menu. */
export const extractionRoutes: RouteObject[] = [
  { path: "sources/:sourceId", element: <SourceTextView /> },
];

/** The Team pages of extraction, drawn inside the shell: the choice of the speech provider. */
export const extractionTeamRoutes: RouteObject[] = [
  { path: "/team/settings", element: <TeamSettings /> },
];

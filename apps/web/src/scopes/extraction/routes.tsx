import type { RouteObject } from "react-router";
import { SourceTextView } from "./SourceTextView.tsx";
import { TeamSettings } from "./TeamSettings.tsx";

/** The screens of extraction, drawn inside the Profile menu. */
export const extractionRoutes: RouteObject[] = [
  { path: "sources/:sourceId", element: <SourceTextView /> },
];

/** The Team pages of extraction, drawn inside the shell: the choice of the speech provider. */
export const extractionTeamRoutes: RouteObject[] = [
  { path: "/team/settings", element: <TeamSettings /> },
];

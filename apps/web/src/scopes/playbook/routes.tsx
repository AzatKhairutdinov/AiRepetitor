import { lazy } from "react";
import type { RouteObject } from "react-router";

// The page loads when opened, not in the first load; the shell shows «Загрузка…» meanwhile.
const TeamStandards = lazy(() =>
  import("./TeamStandards.tsx").then((m) => ({ default: m.TeamStandards })),
);

/** The Team pages of the Playbook, drawn inside the shell. */
export const playbookRoutes: RouteObject[] = [
  { path: "/team/standards", element: <TeamStandards /> },
];

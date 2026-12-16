import { lazy } from "react";
import type { RouteObject } from "react-router";

// The flow drawing and the system map are large: each loads when its Team page opens.
// The shell shows «Загрузка…» meanwhile.
const TeamFlows = lazy(() => import("./TeamFlows.tsx").then((m) => ({ default: m.TeamFlows })));
const loadTeamMap = () => import("./TeamMap.tsx").then((m) => ({ default: m.TeamMap }));
const TeamMap = lazy(loadTeamMap);

/** The Team pages of observability, drawn inside the shell. */
export const observabilityRoutes: RouteObject[] = [
  { path: "/team/flows", element: <TeamFlows /> },
  { path: "/team/map", element: <TeamMap /> },
];

/**
 * Starts loading the map before its page opens, so the code is ready when the person gets there.
 * The shell calls it when the Team menu or the link «Карта системы» gets the pointer or focus.
 * The module loads once: the page's own `lazy` import joins the same request. A failed start is
 * dropped, and the page retries the import when it opens.
 */
export function preloadTeamMap(): void {
  loadTeamMap().catch(() => undefined);
}

import { lazy } from "react";
import type { RouteObject } from "react-router";

// The page loads when opened, not in the first load; the shell shows «Загрузка…» meanwhile.
const TeamCosts = lazy(() => import("./TeamCosts.tsx").then((m) => ({ default: m.TeamCosts })));

/** The Team pages of economy, drawn inside the shell. */
export const economyRoutes: RouteObject[] = [{ path: "/team/costs", element: <TeamCosts /> }];

import type { RouteObject } from "react-router";
import { TeamCosts } from "./TeamCosts.tsx";

/** The Team pages of economy, drawn inside the shell. */
export const economyRoutes: RouteObject[] = [{ path: "/team/costs", element: <TeamCosts /> }];

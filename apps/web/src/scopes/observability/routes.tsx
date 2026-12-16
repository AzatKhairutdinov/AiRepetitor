import { lazy } from "react";
import type { RouteObject } from "react-router";

// The flow drawing and the system map are large: each loads when its Team page opens.
// The shell shows «Загрузка…» meanwhile.
const TeamFlows = lazy(() => import("./TeamFlows.tsx").then((m) => ({ default: m.TeamFlows })));
const TeamMap = lazy(() => import("./TeamMap.tsx").then((m) => ({ default: m.TeamMap })));

/** The Team pages of observability, drawn inside the shell. */
export const observabilityRoutes: RouteObject[] = [
  { path: "/team/flows", element: <TeamFlows /> },
  { path: "/team/map", element: <TeamMap /> },
];

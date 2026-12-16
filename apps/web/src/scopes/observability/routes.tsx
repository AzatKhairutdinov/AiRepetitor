import { Suspense, lazy } from "react";
import type { RouteObject } from "react-router";
import { Loading } from "@/components/kit/loading.tsx";
import { TeamFlows } from "./TeamFlows.tsx";

// The map brings the LikeC4 component, which is large: only the Team page «Карта системы» loads it.
const TeamMap = lazy(() => import("./TeamMap.tsx").then((m) => ({ default: m.TeamMap })));

/** The Team pages of observability, drawn inside the shell. */
export const observabilityRoutes: RouteObject[] = [
  { path: "/team/flows", element: <TeamFlows /> },
  {
    path: "/team/map",
    element: (
      <Suspense fallback={<Loading />}>
        <TeamMap />
      </Suspense>
    ),
  },
];

import { StrictMode, Suspense, lazy } from "react";
import { createRoot } from "react-dom/client";
import type { RouteObject } from "react-router";
import { App } from "./app/App.tsx";
import { Providers } from "./app/Providers.tsx";
import { ShellRoute } from "./app/ShellRoute.tsx";
import { Loading } from "@/components/kit/loading.tsx";
import { SignIn, useSession } from "./scopes/auth/index.ts";
import { intakeRoutes } from "./scopes/intake/index.ts";
import { profileRoute, profileStartRoutes } from "./scopes/profiles/index.ts";
import { SourceTextView } from "./screens/SourceTextView.tsx";
import { TeamCosts } from "./screens/TeamCosts.tsx";
import { TeamFlows } from "./screens/TeamFlows.tsx";
import { TextbookScreen } from "./screens/TextbookScreen.tsx";
import "./styles/tokens.css";

// The map brings the LikeC4 component, which is large: only the Team page «Карта системы» loads it.
const TeamMap = lazy(() => import("./screens/TeamMap.tsx").then((m) => ({ default: m.TeamMap })));

// The route table: each scope gives its routes through its index.ts, and the shell draws them.
const routes: RouteObject[] = [
  ...profileStartRoutes,
  {
    element: <ShellRoute />,
    children: [
      { path: "/team/flows", element: <TeamFlows /> },
      { path: "/team/costs", element: <TeamCosts /> },
      {
        path: "/team/map",
        element: (
          <Suspense fallback={<Loading />}>
            <TeamMap />
          </Suspense>
        ),
      },
      profileRoute([
        { path: "textbook", element: <TextbookScreen /> },
        ...intakeRoutes,
        { path: "sources/:sourceId", element: <SourceTextView /> },
      ]),
    ],
  },
];

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Providers>
      <App routes={routes} useSession={useSession} signIn={<SignIn />} />
    </Providers>
  </StrictMode>,
);

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import type { RouteObject } from "react-router";
import { App } from "./app/App.tsx";
import { Providers } from "./app/Providers.tsx";
import { ShellRoute } from "./app/ShellRoute.tsx";
import { SignIn, useSession } from "./scopes/auth/index.ts";
import { economyRoutes } from "./scopes/economy/index.ts";
import { extractionRoutes, extractionTeamRoutes } from "./scopes/extraction/index.ts";
import { intakeRoutes } from "./scopes/intake/index.ts";
import { observabilityRoutes } from "./scopes/observability/index.ts";
import { profileRoute, profileStartRoutes } from "./scopes/profiles/index.ts";
import { textbookRoutes } from "./scopes/textbook/index.ts";
import "./styles/tokens.css";

// The route table: each scope gives its routes through its index.ts, and the shell draws them.
const routes: RouteObject[] = [
  ...profileStartRoutes,
  {
    element: <ShellRoute />,
    children: [
      ...observabilityRoutes,
      ...economyRoutes,
      ...extractionTeamRoutes,
      profileRoute([...textbookRoutes, ...intakeRoutes, ...extractionRoutes]),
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

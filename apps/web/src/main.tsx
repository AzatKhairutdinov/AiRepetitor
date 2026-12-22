import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import type { RouteObject } from "react-router";
import { App } from "./app/App.tsx";
import { Providers } from "./app/Providers.tsx";
import { ShellRoute } from "./app/ShellRoute.tsx";
import { SignIn, useSession, useSignOut } from "./scopes/auth/index.ts";
import { economyRoutes } from "./scopes/economy/index.ts";
import { extractionRoutes, extractionTeamRoutes } from "./scopes/extraction/index.ts";
import { intakeRoutes, UploadDialog } from "./scopes/intake/index.ts";
import { observabilityRoutes, preloadTeamMap } from "./scopes/observability/index.ts";
import { playbookRoutes } from "./scopes/playbook/index.ts";
import { languageRoutes, profileRoute, profileStartRoutes } from "./scopes/profiles/index.ts";
import { textbookRoutes } from "./scopes/textbook/index.ts";
import "./styles/tokens.css";

// The Team menu and the link «Карта системы» start loading the map before its page opens.
const teamPreloads = { "/team": preloadTeamMap, "/team/map": preloadTeamMap };

// What the menu shows of the account: the email of the session and «Выйти».
function useAccount() {
  const email = useSession().data?.user.email;
  const { button, failure } = useSignOut("menu");
  return { email, signOut: button, failure };
}

// The route table: each scope gives its routes through its index.ts, and the shell draws them.
const routes: RouteObject[] = [
  ...profileStartRoutes,
  {
    element: (
      <ShellRoute preloads={teamPreloads} useAccount={useAccount} uploadDialog={UploadDialog} />
    ),
    children: [
      ...languageRoutes,
      ...observabilityRoutes,
      ...economyRoutes,
      ...extractionTeamRoutes,
      ...playbookRoutes,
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

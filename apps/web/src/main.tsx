import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import type { RouteObject } from "react-router";
import { App } from "./app/App.tsx";
import { Providers } from "./app/Providers.tsx";
import { ShellRoute } from "./app/ShellRoute.tsx";
import { accountRoutes, SignIn, useSession, useSignOut } from "./scopes/auth/index.ts";
import { economyRoutes } from "./scopes/economy/index.ts";
import { extractionRoutes, extractionTeamRoutes } from "./scopes/extraction/index.ts";
import { intakeRoutes, UploadDialog } from "./scopes/intake/index.ts";
import { observabilityRoutes, preloadTeamMap } from "./scopes/observability/index.ts";
import { playbookRoutes } from "./scopes/playbook/index.ts";
import { languageRoutes, profileRoute, profileStartRoutes } from "./scopes/profiles/index.ts";
import { textbookRoutes, textbookTeamRoutes } from "./scopes/textbook/index.ts";
import { workoutsRoutes } from "./scopes/workouts/index.ts";
import { startTheme } from "./shared/theme.ts";
import "./styles/tokens.css";

// The Team menu and the link «Карта системы» start loading the map before its page opens.
const teamPreloads = { "/team": preloadTeamMap, "/team/map": preloadTeamMap };

// What the menu shows of the account: the first name and the email of the session, and «Выйти».
// Not the stored `name`: the sign-up puts the email there.
function useAccount() {
  const user = useSession().data?.user;
  const { button, failure } = useSignOut("menu");
  return { firstName: user?.firstName, email: user?.email, signOut: button, failure };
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
      ...accountRoutes,
      ...observabilityRoutes,
      ...economyRoutes,
      ...extractionTeamRoutes,
      ...playbookRoutes,
      ...textbookTeamRoutes,
      profileRoute([...textbookRoutes, ...intakeRoutes, ...extractionRoutes, ...workoutsRoutes]),
    ],
  },
];

// Here and not in the menu, so the screens without it follow other tabs and the device too.
startTheme();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Providers>
      <App routes={routes} useSession={useSession} signIn={<SignIn />} />
    </Providers>
  </StrictMode>,
);

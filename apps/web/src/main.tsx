import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import type { RouteObject } from "react-router";
import { App } from "./app/App.tsx";
import { Providers } from "./app/Providers.tsx";
import { ShellRoute } from "./app/ShellRoute.tsx";
import {
  accountRoutes,
  entryRoutes,
  joinRoutes,
  shownEmail,
  SignIn,
  startRoutes,
  useSession,
  useSignOut,
} from "./scopes/auth/index.ts";
import { economyRoutes } from "./scopes/economy/index.ts";
import { extractionRoutes, extractionTeamRoutes } from "./scopes/extraction/index.ts";
import { intakeRoutes } from "./scopes/intake/index.ts";
import { observabilityRoutes, preloadTeamMap } from "./scopes/observability/index.ts";
import { playbookRoutes } from "./scopes/playbook/index.ts";
import { languageRoutes, profileRoute, profileStartRoutes } from "./scopes/profiles/index.ts";
import { textbookRoutes, textbookTeamRoutes } from "./scopes/textbook/index.ts";
import { tutorRoutes } from "./scopes/tutor/index.ts";
import { workoutsRoutes } from "./scopes/workouts/index.ts";
import { startTheme } from "./shared/theme.ts";
import "./styles/tokens.css";

// The Team menu and the link «Карта системы» start loading the map before its page opens.
const teamPreloads = { "/team": preloadTeamMap, "/team/map": preloadTeamMap };

// What the menu shows of the account: the names and the email of the session, and «Выйти из аккаунта».
// Not the stored `name`: an account made before «Создать аккаунт» asked for «Имя» holds its email there.
function useAccount() {
  const user = useSession().data?.user;
  const { button, failure } = useSignOut("menu");
  const { firstName, lastName, email } = user ?? {};
  return { firstName, lastName, email: shownEmail(email), signOut: button, failure };
}

// The route table: each scope gives its routes through its index.ts, and the shell draws them.
const routes: RouteObject[] = [
  ...profileStartRoutes,
  ...startRoutes,
  ...entryRoutes,
  {
    element: <ShellRoute preloads={teamPreloads} useAccount={useAccount} />,
    children: [
      ...languageRoutes,
      ...accountRoutes,
      ...tutorRoutes,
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
      <App routes={routes} openRoutes={joinRoutes} useSession={useSession} signIn={<SignIn />} />
    </Providers>
  </StrictMode>,
);

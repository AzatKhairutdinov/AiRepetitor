import { type ReactNode, useState } from "react";
import { matchRoutes, type RouteObject, useLocation, useRoutes } from "react-router";
import { CentredPage } from "@/components/kit/centred-page.tsx";
import { Loading } from "@/components/kit/loading.tsx";

interface AppProps {
  /** The route table the entry file builds from the scopes. */
  routes: RouteObject[];
  /** The pages that need no session: the link of a Tutor. */
  openRoutes?: RouteObject[];
  /** Reads the session of the account. */
  useSession: () => { data: unknown; isPending: boolean };
  /** What an account without a session sees. */
  signIn: ReactNode;
}

/** The session gate: waits for the first answer, asks for sign-in without a session, else draws the route table. A later re-check keeps the screen, so the sign-in form keeps what the Student typed. An open page shows with or without a session. */
export function App({ routes, openRoutes = [], useSession, signIn }: AppProps) {
  const { data: session, isPending } = useSession();
  const open = matchRoutes(openRoutes, useLocation()) !== null;
  const screen = useRoutes(open ? openRoutes : routes);
  const [answered, setAnswered] = useState(!isPending);
  if (!isPending && !answered) setAnswered(true);

  if (open) return screen;
  // On a sheet: plain text on the dark cover would not be readable.
  if (isPending && !answered)
    return (
      <CentredPage>
        <Loading />
      </CentredPage>
    );
  if (!session) return signIn;
  return screen;
}

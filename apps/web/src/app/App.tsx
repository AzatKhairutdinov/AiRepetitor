import { type ReactNode, useState } from "react";
import { type RouteObject, useRoutes } from "react-router";
import { CentredPage } from "@/components/kit/centred-page.tsx";
import { Loading } from "@/components/kit/loading.tsx";

interface AppProps {
  /** The route table the entry file builds from the scopes. */
  routes: RouteObject[];
  /** Reads the session of the account. */
  useSession: () => { data: unknown; isPending: boolean };
  /** What an account without a session sees. */
  signIn: ReactNode;
}

/** The session gate: waits for the first answer, asks for sign-in without a session, else draws the route table. A later re-check keeps the screen, so the sign-in form keeps what the Student typed. */
export function App({ routes, useSession, signIn }: AppProps) {
  const { data: session, isPending } = useSession();
  const screen = useRoutes(routes);
  const [answered, setAnswered] = useState(!isPending);
  if (!isPending && !answered) setAnswered(true);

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

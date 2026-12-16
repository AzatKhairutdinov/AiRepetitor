import type { ReactNode } from "react";
import { type RouteObject, useRoutes } from "react-router";

interface AppProps {
  /** The route table the entry file builds from the scopes. */
  routes: RouteObject[];
  /** Reads the session of the account. */
  useSession: () => { data: unknown; isPending: boolean };
  /** What an account without a session sees. */
  signIn: ReactNode;
}

/** The session gate: waits for the session, asks for sign-in without one, else draws the route table. */
export function App({ routes, useSession, signIn }: AppProps) {
  const { data: session, isPending } = useSession();
  const screen = useRoutes(routes);

  if (isPending) return <main>Загрузка…</main>;
  if (!session) return signIn;
  return screen;
}

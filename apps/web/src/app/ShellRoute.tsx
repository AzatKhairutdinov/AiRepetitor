import { useTeamListFlows } from "@airepetitor/contract/react-query";
import { type ReactNode, Suspense } from "react";
import { Outlet, useParams } from "react-router";
import { AppShell } from "@/components/kit/app-shell.tsx";
import { Loading } from "@/components/kit/loading.tsx";

interface ShellRouteProps {
  /**
   * Loaders that start early, by the Team address a person points at ("/team" is the menu).
   * The entry file fills it from the scopes, since common code cannot import a scope.
   */
  preloads?: Record<string, () => void>;
  /** The account control at the right end of the header. The entry file fills it from the auth scope. */
  account?: ReactNode;
}

/** The frame of the Profile and Team screens, drawn above whichever of them the address names. */
export function ShellRoute({ preloads, account }: ShellRouteProps) {
  const { profileId } = useParams();
  // "Команда" shows only when the Team endpoint lets this account in.
  const team = useTeamListFlows().data?.status === 200;
  return (
    <AppShell
      profileId={profileId}
      team={team}
      account={account}
      onTeamIntent={(to) => preloads?.[to]?.()}
    >
      {/* The screens load their code when opened: the person sees «Загрузка…» meanwhile. */}
      <Suspense fallback={<Loading />}>
        <Outlet />
      </Suspense>
    </AppShell>
  );
}

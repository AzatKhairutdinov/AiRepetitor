import { useTeamListFlows } from "@airepetitor/contract/react-query";
import { Outlet, useParams } from "react-router";
import { AppShell } from "@/components/kit/app-shell.tsx";

/** The frame of the Profile and Team screens, drawn above whichever of them the address names. */
export function ShellRoute() {
  const { profileId } = useParams();
  // "Команда" shows only when the Team endpoint lets this account in.
  const team = useTeamListFlows().data?.status === 200;
  return (
    <AppShell profileId={profileId} team={team}>
      <Outlet />
    </AppShell>
  );
}

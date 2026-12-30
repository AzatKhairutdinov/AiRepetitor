import {
  useGetOnboarding,
  useProfileMaterialsListMaterials,
  useProfilesListProfiles,
  useTeamListFlows,
} from "@airepetitor/contract/react-query";
import { type ReactNode, Suspense, useLayoutEffect, useState } from "react";
import { Outlet, useLocation, useMatch, useNavigationType, useParams } from "react-router";
import { AppShell } from "@/components/kit/app-shell.tsx";
import { Loading } from "@/components/kit/loading.tsx";
import { TopMenu } from "@/components/kit/top-menu.tsx";
import { useStartProfileId } from "@/shared/lastOpened.ts";
import { lessonsPollInterval } from "@/shared/processing.ts";

/** What the menu shows of the account. */
interface Account {
  firstName?: string | null;
  email?: string;
  /** «Выйти». */
  signOut?: ReactNode;
  /** The window of a failed sign-out. It lies outside the menu, whose lists close. */
  failure?: ReactNode;
}

interface ShellRouteProps {
  /**
   * Loaders that start early, by the Team address a person points at ("/team" is the menu).
   * The entry file fills it from the scopes, since common code cannot import a scope.
   */
  preloads?: Record<string, () => void>;
  /** Reads the account. The entry file fills it from the auth scope. */
  useAccount: () => Account;
}

/** The top menu of the signed-in screens, drawn above whichever of them the address names. */
export function ShellRoute({ preloads, useAccount }: ShellRouteProps) {
  const { profileId } = useParams();
  const { firstName, email, signOut, failure } = useAccount();
  // "Команда" shows only when the Team endpoint lets this account in.
  const team = useTeamListFlows().data?.status === 200;

  const profilesQuery = useProfilesListProfiles();
  const profiles = profilesQuery.data?.status === 200 ? profilesQuery.data.data.items : [];
  // A page with no language in its address shows the menu of the last used one.
  const startId = useStartProfileId(profiles);
  const named = profiles.length === 0 || profiles.some((p) => p.id === profileId);
  const current = (named ? profileId : undefined) ?? startId;
  // The shell is on every screen with a menu, so it keeps fresh the list that they share.
  useProfileMaterialsListMaterials(current ?? "", {
    query: {
      enabled: current !== undefined,
      refetchInterval: (query) => lessonsPollInterval(query.state.data),
    },
  });

  // Another page starts at its top. «Назад» (POP) keeps the place, and an address with a hash has
  // its own target. A layout effect runs before the own scroll of a screen, so that one wins.
  const { hash, key } = useLocation();
  const navigationType = useNavigationType();
  useLayoutEffect(() => {
    if (navigationType !== "POP" && !hash) window.scrollTo(0, 0);
  }, [hash, key, navigationType]);

  // The screens load their code when opened: the person sees «Загрузка…» meanwhile.
  const screen = (
    <Suspense fallback={<Loading />}>
      <Outlet />
    </Suspense>
  );
  // The first choice of a language and the entry steps have no menu. With no language there is no
  // menu already, so only an account with one asks for its saved step.
  const choosing = useMatch("/languages") !== null;
  const saved = useGetOnboarding({ query: { enabled: choosing && profiles.length > 0 } }).data;
  const unfinished = saved?.status === 200 && saved.data.step !== "finished";
  // Once the steps show, the menu stays away until the address changes: the last step saves
  // «finished» while the lesson it opens still loads.
  const [shown, setShown] = useState(false);
  const entering = choosing && (shown || unfinished);
  if (shown !== entering) setShown(entering);
  if (choosing && (profiles.length === 0 || entering)) return screen;

  return (
    <>
      <AppShell
        menu={
          <TopMenu
            profileId={current}
            profiles={profiles}
            firstName={firstName}
            email={email}
            team={team}
            signOut={signOut}
            onTeamIntent={(to) => preloads?.[to]?.()}
          />
        }
      >
        {screen}
      </AppShell>
      {failure}
    </>
  );
}

import {
  useProfileMaterialsListMaterials,
  useProfilesGetTextbook,
  useProfilesListProfiles,
  useTeamListFlows,
} from "@airepetitor/contract/react-query";
import { type ComponentType, type ReactNode, Suspense, useLayoutEffect, useState } from "react";
import {
  Outlet,
  useLocation,
  useMatch,
  useNavigate,
  useNavigationType,
  useParams,
} from "react-router";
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
  /** The upload window. The entry file fills it from the intake scope. */
  uploadDialog: ComponentType<{
    profileId: string;
    onClose: () => void;
    onUploaded: (materialId: string) => void;
  }>;
}

/** The top menu of the signed-in screens, drawn above whichever of them the address names. */
export function ShellRoute({ preloads, useAccount, uploadDialog: UploadDialog }: ShellRouteProps) {
  const { profileId } = useParams();
  const navigate = useNavigate();
  const [uploading, setUploading] = useState(false);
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
  const lessonsQuery = useProfileMaterialsListMaterials(current ?? "", {
    query: {
      enabled: current !== undefined,
      refetchInterval: (query) => lessonsPollInterval(query.state.data),
    },
  });
  const lessons = lessonsQuery.data?.status === 200 ? lessonsQuery.data.data.items : [];
  // «Учебник» lists the Topics of the language. The menu needs the data only, not the screens.
  const textbookQuery = useProfilesGetTextbook(current ?? "", {
    query: { enabled: current !== undefined },
  });
  const textbook = textbookQuery.data?.status === 200 ? textbookQuery.data.data.sections : [];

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
  // The first choice of a language has no menu.
  const choosing = useMatch("/languages") !== null;
  if (choosing && profiles.length === 0) return screen;

  return (
    <>
      <AppShell
        menu={
          <TopMenu
            profileId={current}
            profiles={profiles}
            lessons={lessons}
            textbook={textbook}
            firstName={firstName}
            email={email}
            team={team}
            signOut={signOut}
            onUpload={() => setUploading(true)}
            onTextbookIntent={() => {
              if (textbookQuery.isStale) void textbookQuery.refetch({ cancelRefetch: false });
            }}
            onTeamIntent={(to) => preloads?.[to]?.()}
          />
        }
      >
        {screen}
      </AppShell>
      {failure}
      {uploading && current !== undefined && (
        <UploadDialog
          profileId={current}
          onClose={() => setUploading(false)}
          onUploaded={(materialId) => {
            setUploading(false);
            void navigate(`/profiles/${current}/materials/${materialId}`);
          }}
        />
      )}
    </>
  );
}

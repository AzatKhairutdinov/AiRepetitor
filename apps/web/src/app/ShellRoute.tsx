import {
  getProfilesListProfilesQueryKey,
  useGetOnboarding,
  useListLanguages,
  useProfileMaterialsListMaterials,
  useProfilesCreateProfile,
  useProfilesListProfiles,
  useTeamListFlows,
  useTutorClassesListClasses,
} from "@airepetitor/contract/react-query";
import { useQueryClient } from "@tanstack/react-query";
import { type ReactNode, Suspense, useEffect, useLayoutEffect, useState } from "react";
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
import { OFFERED_LANGUAGES } from "@/shared/labels.ts";
import { lastClass, lastSide, rememberSide, useStartProfileId } from "@/shared/lastOpened.ts";
import { lessonsPollInterval } from "@/shared/processing.ts";
import type {
  LanguageCode,
  ProfileList,
} from "../../../../libs/contract/src/client/api.schemas.ts";

const ADD_LANGUAGE_OFFLINE =
  "Не удалось добавить язык: нет связи с сервером. Выберите язык ещё раз.";

/** What the menu shows of the account. */
interface Account {
  firstName?: string | null;
  lastName?: string | null;
  email?: string;
  /** «Выйти из аккаунта». */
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

/** What the menu calls the account: «Имя» and «Фамилия», else the login or the e-mail. */
function shownName(account: Account, list: ProfileList | undefined) {
  const names = [account.firstName, account.lastName].map((part) => part?.trim()).filter(Boolean);
  return names.join(" ") || list?.login || list?.email || account.email || "";
}

/** The side an address belongs to; «Мои данные» and the Team pages belong to neither. */
function sideOf(pathname: string) {
  if (/^\/tutor(\/|$)/.test(pathname)) return "tutor";
  return /^\/(profiles|languages)(\/|$)/.test(pathname) ? "learner" : undefined;
}

/** «+ Добавить язык»: makes the notebook of the language and opens it, empty. */
function useAddLanguage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const createProfile = useProfilesCreateProfile();
  const [problem, setProblem] = useState<string>();
  async function addLanguage(language: LanguageCode) {
    setProblem(undefined);
    try {
      const res = await createProfile.mutateAsync({ data: { language } });
      if (res.status !== 201) return setProblem(res.data.message);
      await queryClient.invalidateQueries({ queryKey: getProfilesListProfilesQueryKey() });
      void navigate(`/profiles/${res.data.id}`);
    } catch {
      setProblem(ADD_LANGUAGE_OFFLINE);
    }
  }
  return {
    onAddLanguage: (language: LanguageCode) => void addLanguage(language),
    addingLanguage: createProfile.isPending,
    problem,
  };
}

/** The top menu of the signed-in screens, drawn above whichever of them the address names. */
export function ShellRoute({ preloads, useAccount }: ShellRouteProps) {
  const { profileId, classId } = useParams();
  const account = useAccount();
  const { signOut, failure } = account;
  // "Команда" shows only when the Team endpoint lets this account in.
  const team = useTeamListFlows().data?.status === 200;

  const profilesQuery = useProfilesListProfiles();
  const list = profilesQuery.data?.status === 200 ? profilesQuery.data.data : undefined;
  const profiles = list?.items ?? [];
  const classes = list?.classes ?? [];
  // The own notebooks and the class notebooks.
  const notebooks = [...profiles, ...classes];
  // A page with no language in its address shows the menu of the last used one.
  const startId = useStartProfileId(notebooks);
  const named = notebooks.length === 0 || notebooks.some((p) => p.id === profileId);
  const current = (named ? profileId : undefined) ?? startId;
  // The shell is on every screen with a menu, so it keeps fresh the list that they share.
  useProfileMaterialsListMaterials(current ?? "", {
    query: {
      enabled: current !== undefined,
      refetchInterval: (query) => lessonsPollInterval(query.state.data),
    },
  });

  const { pathname, hash, key } = useLocation();
  // A page of neither side keeps the menu of the last one.
  const addressSide = sideOf(pathname);
  useEffect(() => {
    if (addressSide) rememberSide(addressSide);
  }, [addressSide]);
  const cabinetFirst = list?.tutor && profiles.length === 0;
  const side = addressSide ?? lastSide() ?? (cabinetFirst ? "tutor" : "learner");
  const tutorSide = side === "tutor" && list?.tutor !== false;
  const cabinet = useTutorClassesListClasses({ query: { enabled: tutorSide } }).data;
  const cabinetClasses = cabinet?.status === 200 ? cabinet.data.items : [];
  // The class of the address, else the last one of this device: the tabs stay on «Мои данные».
  const shownClass =
    cabinetClasses.find((c) => c.id === classId) ??
    cabinetClasses.find((c) => c.id === lastClass()) ??
    cabinetClasses[0];

  const offeredData = useListLanguages().data?.data.items;
  // A read-only notebook does not take its language.
  const taken = new Set(profiles.filter((p) => !p.readOnly).map((p) => p.language));
  const languages = OFFERED_LANGUAGES.flatMap(
    (code) => offeredData?.find((l) => l.code === code && !taken.has(l.code)) ?? [],
  );
  const adding = useAddLanguage();

  // Another page starts at its top. «Назад» (POP) keeps the place, and an address with a hash has
  // its own target. A layout effect runs before the own scroll of a screen, so that one wins.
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
  // The first choice of a language and the entry steps have no menu. With no notebook and no
  // cabinet there is no menu already, so only an account with a language asks for its saved step.
  const choosing = useMatch("/languages") !== null;
  const saved = useGetOnboarding({ query: { enabled: choosing && profiles.length > 0 } }).data;
  const unfinished = saved?.status === 200 && saved.data.step !== "finished";
  // Once the steps show, the menu stays away until the address changes: the last step saves
  // «finished» while the lesson it opens still loads.
  const [shown, setShown] = useState(false);
  const entering = choosing && (shown || unfinished);
  if (shown !== entering) setShown(entering);
  if (choosing && ((notebooks.length === 0 && !list?.tutor) || entering)) return screen;

  return (
    <>
      <AppShell
        menu={
          <TopMenu
            profileId={tutorSide ? undefined : current}
            classId={shownClass?.id}
            tutorSide={tutorSide}
            tutor={list?.tutor}
            profiles={profiles}
            classes={classes}
            languages={languages}
            {...adding}
            name={shownName(account, list)}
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

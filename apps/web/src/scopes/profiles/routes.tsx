import type { RouteObject } from "react-router";
import { ChooseLanguage } from "./ChooseLanguage.tsx";
import { ChooseProfile } from "./ChooseProfile.tsx";
import { EntryGate } from "./EntryGate.tsx";
import { ProfileHome } from "./ProfileHome.tsx";
import { ProfileLayout } from "./ProfileLayout.tsx";

/** The first page: it leads to the lesson to open, or a new Learner to the entry steps. */
export const profileStartRoutes: RouteObject[] = [
  {
    path: "/",
    element: (
      <EntryGate>
        <ChooseProfile />
      </EntryGate>
    ),
  },
];

/**
 * The choice of a language, or the entry steps while they are not finished. It is drawn in the shell:
 * with a language and no steps, the menu is above it.
 */
export const languageRoutes: RouteObject[] = [
  {
    path: "/languages",
    element: (
      <EntryGate>
        <ChooseLanguage />
      </EntryGate>
    ),
  },
];

/** The screens of one language, with its home page; the other scopes give the screens beside it. */
export const profileRoute = (screens: RouteObject[]): RouteObject => ({
  path: "/profiles/:profileId",
  element: <ProfileLayout />,
  children: [{ index: true, element: <ProfileHome /> }, ...screens],
});

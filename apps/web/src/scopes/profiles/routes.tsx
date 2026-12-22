import type { RouteObject } from "react-router";
import { ChooseLanguage } from "./ChooseLanguage.tsx";
import { ChooseProfile } from "./ChooseProfile.tsx";
import { ProfileHome } from "./ProfileHome.tsx";
import { ProfileLayout } from "./ProfileLayout.tsx";

/** The first page: it leads to the lesson to open. */
export const profileStartRoutes: RouteObject[] = [{ path: "/", element: <ChooseProfile /> }];

/** The choice of a language. It is drawn in the shell: with a language, the menu is above it. */
export const languageRoutes: RouteObject[] = [{ path: "/languages", element: <ChooseLanguage /> }];

/** The screens of one language, with its home page; the other scopes give the screens beside it. */
export const profileRoute = (screens: RouteObject[]): RouteObject => ({
  path: "/profiles/:profileId",
  element: <ProfileLayout />,
  children: [{ index: true, element: <ProfileHome /> }, ...screens],
});

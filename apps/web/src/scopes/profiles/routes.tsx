import type { RouteObject } from "react-router";
import { ChooseLanguage } from "./ChooseLanguage.tsx";
import { ChooseProfile } from "./ChooseProfile.tsx";
import { ProfileHome } from "./ProfileHome.tsx";
import { ProfileLayout } from "./ProfileLayout.tsx";

/** The screens before a Profile is open: the list of Profiles and the choice of a language. */
export const profileStartRoutes: RouteObject[] = [
  { path: "/", element: <ChooseProfile /> },
  { path: "/languages", element: <ChooseLanguage /> },
];

/** The Profile menu with its home screen; the other scopes give the screens that open beside it. */
export const profileRoute = (screens: RouteObject[]): RouteObject => ({
  path: "/profiles/:profileId",
  element: <ProfileLayout />,
  children: [{ index: true, element: <ProfileHome /> }, ...screens],
});

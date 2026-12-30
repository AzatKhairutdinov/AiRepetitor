import { lazy } from "react";
import { Navigate, type RouteObject } from "react-router";
import { ENTRY_ADDRESSES } from "./entry.ts";
import { Join } from "./Join.tsx";
import { TutorStart } from "./TutorStart.tsx";

// The page loads when opened, not in the first load; the shell shows «Загрузка…» meanwhile.
const MyData = lazy(() => import("./MyData.tsx").then((m) => ({ default: m.MyData })));

/** The page of the Tutor's link. It needs no session, so the app draws it outside the session gate. */
export const joinRoutes: RouteObject[] = [{ path: "/join/:token", element: <Join /> }];

/** The addresses of the two forms. The session gate draws the entry there; a signed-in person goes on to the main address. */
export const entryRoutes: RouteObject[] = ENTRY_ADDRESSES.map(({ path }) => ({
  path,
  element: <Navigate to="/" replace />,
}));

/** Where a new «Репетитор» account starts, outside the shell. */
export const startRoutes: RouteObject[] = [{ path: "/tutor-start", element: <TutorStart /> }];

/** The pages of the account, drawn inside the shell. The menu links to them. */
export const accountRoutes: RouteObject[] = [{ path: "/account", element: <MyData /> }];

import { lazy } from "react";
import type { RouteObject } from "react-router";

// The page loads when opened, not in the first load; the shell shows «Загрузка…» meanwhile.
const MyData = lazy(() => import("./MyData.tsx").then((m) => ({ default: m.MyData })));

/** The pages of the account, drawn inside the shell. The menu links to them. */
export const accountRoutes: RouteObject[] = [{ path: "/account", element: <MyData /> }];

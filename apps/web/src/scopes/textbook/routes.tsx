import { lazy } from "react";
import type { RouteObject } from "react-router";

// The textbook loads when opened, not in the first load; the Profile menu shows «Загрузка…» meanwhile.
const TextbookScreen = lazy(() =>
  import("./TextbookScreen.tsx").then((m) => ({ default: m.TextbookScreen })),
);

/** The screens of the textbook, drawn inside the Profile menu. */
export const textbookRoutes: RouteObject[] = [{ path: "textbook", element: <TextbookScreen /> }];

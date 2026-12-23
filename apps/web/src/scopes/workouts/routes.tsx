import { lazy } from "react";
import type { RouteObject } from "react-router";

// «Тренажёр» loads when opened, not in the first load; the shell shows «Загрузка…» meanwhile.
const TrainerScreen = lazy(() =>
  import("./TrainerScreen.tsx").then((m) => ({ default: m.TrainerScreen })),
);

/** The screen of «Тренажёр», drawn under the top menu. */
export const workoutsRoutes: RouteObject[] = [{ path: "trainer", element: <TrainerScreen /> }];

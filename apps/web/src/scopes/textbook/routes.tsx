import { lazy } from "react";
import type { RouteObject } from "react-router";

// The textbook and «Словарь» load when opened, not in the first load; the shell shows «Загрузка…»
// meanwhile.
const TextbookScreen = lazy(() =>
  import("./TextbookScreen.tsx").then((m) => ({ default: m.TextbookScreen })),
);
const DictionaryScreen = lazy(() =>
  import("./DictionaryScreen.tsx").then((m) => ({ default: m.DictionaryScreen })),
);
const VerbCredits = lazy(() =>
  import("./VerbCredits.tsx").then((m) => ({ default: m.VerbCredits })),
);
const TeamVerbs = lazy(() => import("./TeamVerbs.tsx").then((m) => ({ default: m.TeamVerbs })));

/** The screens of the textbook and of «Словарь», drawn under the top menu. */
export const textbookRoutes: RouteObject[] = [
  { path: "textbook", element: <TextbookScreen /> },
  // The page of one Topic.
  { path: "textbook/:topicId", element: <TextbookScreen /> },
  { path: "dictionary", element: <DictionaryScreen /> },
  // The sources of the verb forms of the window «Спряжение».
  { path: "dictionary/credits", element: <VerbCredits /> },
  { path: "dictionary/credits/sr", element: <VerbCredits language="sr" /> },
];

/** The Team page of the verbs with no full table, drawn inside the shell. */
export const textbookTeamRoutes: RouteObject[] = [{ path: "/team/verbs", element: <TeamVerbs /> }];

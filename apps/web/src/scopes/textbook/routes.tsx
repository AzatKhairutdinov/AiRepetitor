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

/** The screens of the textbook and of «Словарь», drawn under the top menu. */
export const textbookRoutes: RouteObject[] = [
  { path: "textbook", element: <TextbookScreen /> },
  // The page of one Topic.
  { path: "textbook/:topicId", element: <TextbookScreen /> },
  { path: "dictionary", element: <DictionaryScreen /> },
];

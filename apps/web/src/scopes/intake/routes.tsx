import { lazy } from "react";
import type { RouteObject } from "react-router";

// The card loads when opened, not in the first load; the shell shows «Загрузка…» meanwhile.
const MaterialCard = lazy(() =>
  import("./MaterialCard.tsx").then((m) => ({ default: m.MaterialCard })),
);

/** The screens of intake, drawn under the top menu. */
export const intakeRoutes: RouteObject[] = [
  { path: "materials/:materialId", element: <MaterialCard /> },
];

import { lazy } from "react";
import type { RouteObject } from "react-router";

// The card loads when opened, not in the first load; the Profile menu shows «Загрузка…» meanwhile.
const MaterialCard = lazy(() =>
  import("./MaterialCard.tsx").then((m) => ({ default: m.MaterialCard })),
);

/** The screens of intake, drawn inside the Profile menu. */
export const intakeRoutes: RouteObject[] = [
  { path: "materials/:materialId", element: <MaterialCard /> },
];

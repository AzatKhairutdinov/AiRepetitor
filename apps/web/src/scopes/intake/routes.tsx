import type { RouteObject } from "react-router";
import { MaterialCard } from "./MaterialCard.tsx";

/** The screens of intake, drawn inside the Profile menu. */
export const intakeRoutes: RouteObject[] = [
  { path: "materials/:materialId", element: <MaterialCard /> },
];

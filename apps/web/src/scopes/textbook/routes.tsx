import type { RouteObject } from "react-router";
import { TextbookScreen } from "./TextbookScreen.tsx";

/** The screens of the textbook, drawn inside the Profile menu. */
export const textbookRoutes: RouteObject[] = [{ path: "textbook", element: <TextbookScreen /> }];

import { lazy } from "react";
import type { RouteObject } from "react-router";

// The cabinet loads when opened, not in the first load; the shell shows «Загрузка…» meanwhile.
const TutorGate = lazy(() => import("./TutorGate.tsx").then((m) => ({ default: m.TutorGate })));
const TutorHome = lazy(() => import("./TutorHome.tsx").then((m) => ({ default: m.TutorHome })));
const ClassForm = lazy(() => import("./ClassForm.tsx").then((m) => ({ default: m.ClassForm })));
const ClassLayout = lazy(() =>
  import("./ClassLayout.tsx").then((m) => ({ default: m.ClassLayout })),
);
const Lessons = lazy(() => import("./Lessons.tsx").then((m) => ({ default: m.Lessons })));
const LessonPage = lazy(() => import("./LessonPage.tsx").then((m) => ({ default: m.LessonPage })));
const Journal = lazy(() => import("./Journal.tsx").then((m) => ({ default: m.Journal })));

/** The screens of the Tutor's cabinet, drawn under the top menu. */
export const tutorRoutes: RouteObject[] = [
  {
    path: "tutor",
    element: <TutorGate />,
    children: [
      { index: true, element: <TutorHome /> },
      { path: "classes/new", element: <ClassForm /> },
      {
        path: "classes/:classId",
        element: <ClassLayout />,
        children: [
          { index: true, element: <Lessons /> },
          { path: "lessons/:lessonId", element: <LessonPage /> },
          { path: "journal", element: <Journal /> },
        ],
      },
    ],
  },
];

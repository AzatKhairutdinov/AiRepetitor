import { Navigate } from "react-router";
import { lastClass } from "@/shared/lastOpened.ts";
import { ClassForm } from "./ClassForm.tsx";
import { useClasses } from "./classroom.ts";

/** «Уроки» of the class that this device opened last, or «Первый класс» with no class. */
export function TutorHome() {
  const classes = useClasses();
  const last = lastClass();
  const open = classes.find((c) => c.id === last) ?? classes[0];
  return open ? <Navigate to={`/tutor/classes/${open.id}`} replace /> : <ClassForm first />;
}

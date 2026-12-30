import type { ClassLesson } from "../../../../../libs/contract/src/client/api.schemas.ts";

export type LessonState = "preparing" | "check" | "given";

export const LESSON_STATE: Record<LessonState, string> = {
  preparing: "Готовится",
  check: "Проверьте",
  given: "Выдан",
};

/** A lesson that stopped waits for its Tutor, as a prepared one does. */
export function lessonState({
  status,
  textbookStatus,
  givenAt,
}: Pick<ClassLesson, "status" | "textbookStatus" | "givenAt">): LessonState {
  if (givenAt) return "given";
  if (status === "failed" || status === "noLanguage") return "check";
  return status === "digestReady" && textbookStatus !== "pending" ? "check" : "preparing";
}

/** «29.12». */
export const lessonDate = (createdAt: string) =>
  new Date(createdAt).toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit" });

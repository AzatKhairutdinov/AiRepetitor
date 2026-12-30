import type {
  ClassLanguage,
  ClassNotebook,
  MaterialStatus,
  MaterialSummary,
  Profile,
  SourceStatus,
  TextbookStatus,
} from "../../../../libs/contract/src/client/api.schemas.ts";

export const MATERIAL_STATUS: Record<MaterialStatus, string> = {
  uploading: "загружается",
  uploaded: "идёт обработка",
  queued: "идёт обработка",
  processing: "идёт обработка",
  digestReady: "конспект готов",
  failed: "ошибка",
  noLanguage: "нет конспекта",
};

/**
 * A notebook as the window of the name calls it: that of a class by the class and the Tutor, that
 * of a former class by the language and the class, any other by its language.
 */
export const notebookName = (
  notebook: Pick<Profile, "name" | "formerClass"> &
    Partial<Pick<ClassNotebook, "className" | "tutorName">>,
) => {
  if (notebook.className !== undefined) return `${notebook.className} · ${notebook.tutorName}`;
  if (notebook.formerClass) return `${notebook.name} · из класса «${notebook.formerClass}»`;
  return notebook.name;
};

/** «испанскому»: «ничего по …», the language of the Profile by the same rule as the API. */
export const languageDative = (language: string) => language.toLowerCase().replace(/ий$/, "ому");

/** What became of the Material in the Profile's Textbook. */
export const TEXTBOOK_STATUS: Record<TextbookStatus, string> = {
  pending: "Дополняю Учебник…",
  done: "Учебник дополнен",
  failed: "Не получилось дополнить Учебник",
};

export const SOURCE_STATUS: Record<SourceStatus, string> = {
  uploading: "загружается",
  uploaded: "загружен",
  queued: "в очереди",
  extracting: "извлекается",
  extracted: "текст извлечён",
  failed: "ошибка",
};

export const materialTitle = (m: Pick<MaterialSummary, "title" | "createdAt">) =>
  m.title ??
  `Материал от ${new Date(m.createdAt).toLocaleString("ru-RU", { dateStyle: "medium", timeStyle: "short" })}`;

const plural = new Intl.PluralRules("ru");

/** The number with the Russian form of its noun: «1 тема», «2 темы», «5 тем». */
export const counted = (count: number, one: string, few: string, many: string) => {
  const form = plural.select(count);
  return `${count} ${form === "one" ? one : form === "few" ? few : many}`;
};

/** «1 тема», «2 темы», «5 тем». */
export const topicsLabel = (count: number) => counted(count, "тема", "темы", "тем");

/** The languages offered for a new notebook and a new class; lessons in other languages stay. */
export const OFFERED_LANGUAGES: ClassLanguage[] = ["es", "en", "sr", "fr", "de"];

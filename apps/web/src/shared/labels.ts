import type {
  MaterialStatus,
  MaterialSummary,
  SourceStatus,
  TextbookStatus,
} from "../../../../libs/contract/src/client/api.schemas.ts";

export const MATERIAL_STATUS: Record<MaterialStatus, string> = {
  uploading: "загружается",
  uploaded: "загружен",
  queued: "в очереди",
  processing: "обрабатывается",
  digestReady: "конспект готов",
  failed: "ошибка",
};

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

export const materialTitle = (m: MaterialSummary) =>
  m.title ??
  `Материал от ${new Date(m.createdAt).toLocaleString("ru-RU", { dateStyle: "medium", timeStyle: "short" })}`;

const plural = new Intl.PluralRules("ru");

/** «1 тема», «2 темы», «5 тем». */
export const topicsLabel = (count: number) => {
  const form = plural.select(count);
  return `${count} ${form === "one" ? "тема" : form === "few" ? "темы" : "тем"}`;
};

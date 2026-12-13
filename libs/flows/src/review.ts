/** One Methodologist finding. The last three are about a Textbook edit. */
export interface ReviewError {
  kind: "факт" | "пропуск" | "шаблон" | "простой русский" | "добавлено" | "слиты ракурсы" | "дубль";
  quote: string;
  fix: string;
}

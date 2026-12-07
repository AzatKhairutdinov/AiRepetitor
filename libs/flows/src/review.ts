/** One Methodologist finding. */
export interface ReviewError {
  kind: "факт" | "пропуск" | "шаблон" | "простой русский";
  quote: string;
  fix: string;
}

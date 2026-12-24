// The five cases of the check of a file, for a Profile «Испанский». Each file is the text that the
// app reads from it, and `skipped` says what the check must do with it.

export interface Case {
  name: string;
  files: { fileName: string; text: string; skipped: boolean }[];
}

const LESSON = `# Lección 5. Un día normal

Me llamo Lucía y vivo en Sevilla. Me levanto a las siete y desayuno café con tostadas.

## Ejercicio 1. Completa las frases

1. Yo ___ (levantarse) a las siete.
2. Mi hermano ___ (trabajar) en un hospital.`;

export const CASES: readonly Case[] = [
  {
    name: "Лист с расчётами и набросок меню",
    files: [
      {
        fileName: "scan.jpg",
        skipped: true,
        text: `4500 + 1280 = 5780
5780 - 900 = 4880
4880 / 2 = 2440

Меню сайта (набросок):
[Главная] [Цены] [Доставка] [Контакты]
кнопка «Заказать» справа`,
      },
    ],
  },
  {
    name: "Конспект на русском о правилах испанского",
    files: [
      {
        fileName: "konspekt.docx",
        skipped: false,
        text: `Конспект. Два глагола «быть»

Первый берём для постоянных признаков: кто человек по профессии, откуда он, какой у него характер.
Второй берём для состояния и места: где предмет лежит, как человек себя чувствует сейчас.

Прошедшее законченное время: у глаголов первой группы в первом лице на конце ударная гласная.
Не забывать про ударение, иначе получится настоящее время.`,
      },
    ],
  },
  {
    name: "Урок с текстом на испанском",
    files: [{ fileName: "leccion.pdf", skipped: false, text: LESSON }],
  },
  {
    name: "Урок и лишняя картинка",
    files: [
      { fileName: "leccion.pdf", skipped: false, text: LESSON },
      {
        fileName: "screenshot.png",
        skipped: true,
        text: `9:41
Настройки
Авиарежим
Wi-Fi: Домашняя сеть
Bluetooth: Вкл.
Аккумулятор 54 %`,
      },
    ],
  },
  {
    name: "Материал на другом иностранном языке",
    files: [
      {
        fileName: "lektion.pdf",
        skipped: true,
        text: `# Lektion 3. Mein Tag

Ich heiße Anna und wohne in Hamburg. Ich stehe um sieben Uhr auf und trinke einen Kaffee.

## Übung 1. Ergänzen Sie die Sätze

1. Ich ___ (aufstehen) um sieben Uhr.
2. Mein Bruder ___ (arbeiten) im Krankenhaus.`,
      },
    ],
  },
];

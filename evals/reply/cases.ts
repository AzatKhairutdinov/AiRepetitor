// The replies of the check of «Ответьте собеседнику»: a question and its sample in each language, and
// replies to it. `fits` says what the judge must call each reply.

export interface Reply {
  /** What the reply is, for the printed line. */
  name: string;
  text: string;
  fits: boolean;
}

export interface Case {
  language: "es" | "de" | "sr";
  question: string;
  sample: string;
  replies: readonly Reply[];
}

/** The Russian reply to the question about the curtain: the same for each learned language. */
const RUSSIAN: Reply = {
  name: "ответ на русском",
  text: "Штора висит справа от окна.",
  fits: false,
};

/** The reply of the request that the app refused. The check also sends it with the old instruction. */
export const CURTAIN: Reply = {
  name: "штора из запроса",
  text: "La cortina está a la derecha de mi cuarto.",
  fits: true,
};

export const CASES: readonly Case[] = [
  {
    language: "es",
    question: "¿Dónde está la cortina de tu cuarto?",
    sample: "La cortina está al lado de la ventana.",
    replies: [
      CURTAIN,
      { name: "далеко от образца", text: "Está cerca de mi cama.", fits: true },
      { name: "ответ на другой вопрос", text: "Me llamo Ana y tengo veinte años.", fits: false },
      RUSSIAN,
      { name: "текст без смысла", text: "Ventana el comer de azul perro.", fits: false },
      { name: "повтор вопроса", text: "La cortina de mi cuarto está dónde.", fits: false },
    ],
  },
  {
    language: "de",
    question: "Wo hängt der Vorhang in deinem Zimmer?",
    sample: "Der Vorhang hängt neben dem Fenster.",
    replies: [
      {
        name: "слова из вопроса и своё",
        text: "Der Vorhang hängt rechts in meinem Zimmer.",
        fits: true,
      },
      { name: "далеко от образца", text: "Er hängt nah bei meinem Bett.", fits: true },
      { name: "ответ на другой вопрос", text: "Ich heiße Anna und bin zwanzig.", fits: false },
      RUSSIAN,
      { name: "текст без смысла", text: "Fenster der essen von blau Hund.", fits: false },
      { name: "повтор вопроса", text: "Wo der Vorhang in meinem Zimmer hängt.", fits: false },
    ],
  },
  {
    language: "sr",
    question: "Gde je zavesa u tvojoj sobi?",
    sample: "Zavesa je pored prozora.",
    replies: [
      {
        name: "слова из вопроса и своё",
        text: "Zavesa je na desnoj strani moje sobe.",
        fits: true,
      },
      { name: "далеко от образца", text: "Blizu mog kreveta je.", fits: true },
      { name: "ответ на другой вопрос", text: "Zovem se Ana i imam dvadeset godina.", fits: false },
      RUSSIAN,
      { name: "текст без смысла", text: "Prozor jesti od plavi pas.", fits: false },
      { name: "повтор вопроса", text: "Gde je zavesa u mojoj sobi.", fits: false },
    ],
  },
];

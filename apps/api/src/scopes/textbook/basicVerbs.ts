// The simplest verbs of each learned language (ADR 0033). A Learner knows them from the first
// lessons, so the word step never puts one into «Словарь»: the Tutor gets the list, and code drops
// a verb of it. A verb a Learner often gets wrong, such as «pedir» or «dormir», is not in a list.
import { cyrillicToLatin } from "@airepetitor/formats/serbian";
import type { LanguageCode } from "../../../../../libs/contract/src/server/api.schemas.ts";

const list = (text: string) => text.split(" ");

/** The first forms, as the dictionary of the language writes them. Serbian is in Latin letters. */
export const BASIC_VERBS: Record<LanguageCode, readonly string[]> = {
  es: list(
    "ser estar haber tener hacer ir venir poder querer decir ver dar saber hablar comer beber vivir trabajar leer escribir estudiar gustar comprar mirar escuchar",
  ),
  en: list(
    "be have do go come can say see give know want eat drink live work speak talk read write like get make take look listen",
  ),
  fr: list(
    "être avoir faire aller venir pouvoir vouloir devoir dire voir donner savoir parler manger boire vivre habiter travailler lire écrire aimer acheter regarder écouter étudier",
  ),
  de: list(
    "sein haben werden machen gehen kommen sagen sehen geben wissen wollen können müssen essen trinken wohnen leben sprechen arbeiten lesen schreiben lernen hören kaufen mögen heißen",
  ),
  it: list(
    "essere avere fare andare venire potere volere dovere dire vedere dare sapere parlare mangiare bere vivere abitare lavorare leggere scrivere studiare piacere comprare guardare ascoltare",
  ),
  pt: list(
    "ser estar haver ter fazer ir vir poder querer dizer ver dar saber falar comer beber viver morar trabalhar ler escrever estudar gostar comprar olhar ouvir",
  ),
  tr: list(
    "olmak etmek yapmak gitmek gelmek demek söylemek görmek vermek bilmek istemek yemek içmek yaşamak oturmak çalışmak konuşmak okumak yazmak dinlemek almak sevmek bakmak anlamak",
  ),
  sr: list(
    "biti imati raditi ići doći moći hteti htjeti reći videti vidjeti dati znati želeti željeti jesti piti živeti živjeti govoriti čitati pisati učiti voleti voljeti kupiti kupovati slušati gledati morati",
  ),
  ja: list(
    "する ある いる 行く いく 来る くる 言う いう 見る みる 食べる たべる 飲む のむ 知る 思う 話す 読む 書く 聞く 買う 住む 働く 勉強する 分かる わかる できる なる 持つ 作る 寝る",
  ),
  ko: list(
    "하다 이다 있다 없다 되다 가다 오다 보다 주다 먹다 마시다 알다 모르다 말하다 읽다 쓰다 듣다 사다 살다 일하다 공부하다 좋아하다 만들다 자다 원하다",
  ),
  zh: list(
    "是 有 在 做 去 来 來 说 說 看 给 給 知道 想 要 能 会 會 可以 吃 喝 住 工作 学习 學習 喜欢 喜歡 读 讀 写 寫 听 聽 买 買 叫",
  ),
};

/** A verb as the lists write it: lower case, Serbian in Latin letters, English without «to». */
function listed(word: string, language: LanguageCode): string {
  const verb = word.normalize("NFC").trim().toLowerCase();
  if (language === "en") return verb.replace(/^to\s+/, "");
  return language === "sr" ? cyrillicToLatin(verb) : verb;
}

/** Whether the word, a verb in its first form, is one of the simplest verbs of the language. */
export const isBasicVerb = (word: string, language: LanguageCode) =>
  BASIC_VERBS[language].includes(listed(word, language));

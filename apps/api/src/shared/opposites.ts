// Words that differ by their meaning only: words of place, time and frequency, and common
// adjectives. A sentence with one of them in place of the other is still right, so «Найди ошибку»
// takes no such pair as a mistake (ADR 0050). Forms of grammar are not listed: they make real errors.
import { cyrillicToLatin } from "@airepetitor/formats/serbian";
import type { LanguageCode } from "../../../../libs/contract/src/server/api.schemas.ts";

const list = (text: string) => text.split(" ");

/** What «*» stands for at the end of an adjective: the endings of its gender, number and case. */
const ENDINGS: Partial<Record<LanguageCode, readonly string[]>> = {
  es: ["o", "a", "os", "as"],
  pt: ["o", "a", "os", "as"],
  it: ["o", "a", "i", "e"],
  fr: ["", "e", "s", "es"],
  de: ["", "e", "er", "es", "en", "em"],
  sr: ["", "i", "a", "o", "e", "u"],
};

/**
 * A pair is two sides joined by «/»; the forms of one side are joined by «,». Serbian is in Latin
 * letters. A few German and Serbian forms are not listed: the spell check reads them as typos
 * (ADR 0050).
 */
const OPPOSITES: Record<LanguageCode, readonly string[]> = {
  es: list(
    "encima/debajo arriba/abajo sobre/bajo delante/detrás adelante/atrás dentro/fuera adentro/afuera cerca/lejos izquierda/derecha antes/después temprano/tarde ayer/hoy hoy/mañana ayer/mañana siempre/nunca,jamás más/menos much*/poc* grande,grandes,gran/pequeñ* buen,buen*/mal,mal* bien/mal nuev*/viej* joven,jóvenes/viej*,mayor,mayores alt*/baj* largo,larga,largos,largas/cort* car*/barat* caliente,calientes/frí* fácil,fáciles/difícil,difíciles rápid*/lent* llen*/vací* limpi*/suci* abiert*/cerrad* clar*/oscur* primer,primer*/últim* gordo,gorda,gordos,gordas/delgad* feliz,felices,content*/triste,tristes con/sin",
  ),
  en: list(
    "on/under above/below over/under up/down in/out inside/outside near/far left/right before/after early/late yesterday/today today/tomorrow yesterday/tomorrow always/never often/rarely,seldom more/less many,much/few,little big,large/small,little good/bad new/old young/old long/short tall/short high/low hot/cold cheap/expensive easy/difficult,hard fast/slow full/empty clean/dirty open/closed light/dark first/last happy/sad with/without",
  ),
  fr: list(
    "sur/sous dessus/dessous devant/derrière dedans/dehors près/loin gauche/droite avant/après tôt/tard hier/aujourd'hui aujourd'hui/demain hier/demain toujours,souvent/jamais souvent/rarement plus/moins beaucoup/peu grand*/petit* bon,bonne,bons,bonnes/mauvais,mauvaise,mauvaises nouveau,nouvel,nouvelle,nouveaux,nouvelles,neuf,neuve,jeune,jeunes/vieux,vieil,vieille,vieilles haut*/bas,basse,basses long,longue,longs,longues/court* chaud*/froid* facile,faciles/difficile,difficiles rapide,rapides/lent* plein*/vide* propre,propres/sale,sales ouvert*/fermé* clair*/foncé*,sombre,sombres premier,première/dernier,dernière avec/sans",
  ),
  de: list(
    "vor/hinter oben/unten drinnen/draußen nah/weit links/rechts vor/nach früh/spät gestern/heute heute/morgen gestern/morgen immer/nie,niemals oft/selten mehr/weniger viel*/wenig* groß*/klein* gut*/schlecht* neu*,jung*/alt* lang*/kurz* hoch,hohe,hohen,hoher,hohes/niedrig* heiß*/kalt* teuer,teure,teuren,teurer,teures/billig* leicht*/schwer*,schwierig* schnell*/langsam* voll*/leer* sauber*/schmutzig* offene,offenen,offener,offenes/geschlossen* hell*/dunkel,dunkle,dunklen,dunkler,dunkles mit/ohne",
  ),
  it: list(
    "sopra/sotto su/giù davanti/dietro dentro/fuori vicino/lontano sinistra/destra prima/dopo presto/tardi ieri/oggi oggi/domani ieri/domani sempre/mai spesso/raramente più/meno molt*/poc*,pochi,poche grande,grandi/piccol* buon,buon*/cattiv* nuov*,giovane,giovani/vecchi,vecchio,vecchia,vecchie alt*/bass* lung*,lunghi,lunghe/cort* caldo,calda,caldi,calde/fredd* car*/economic* facile,facili/difficile,difficili veloce,veloci/lent* pien*/vuot* pulit*/sporc*,sporchi,sporche apert*/chius* chiar*/scur* prim*/ultim* bene/male con/senza",
  ),
  pt: list(
    "cima/baixo,embaixo acima/abaixo sobre/sob frente/trás,atrás dentro/fora perto/longe esquerda/direita antes/depois cedo/tarde ontem/hoje hoje/amanhã ontem/amanhã sempre/nunca,jamais mais/menos muit*/pouc* grande,grandes/pequen* bom,boa,bons,boas/mau,má,maus,más,ruim,ruins nov*,jovem,jovens/velh* alt*/baix* comprid*,long*/curt* quente,quentes/fri* car*/barat* fácil,fáceis/difícil,difíceis rápid*/lent* chei*/vazi* limp*/suj* abert*/fechad* clar*/escur* primeir*/últim* bem/mal com/sem",
  ),
  tr: list(
    "üst/alt üstünde/altında yukarı/aşağı ön/arka önünde/arkasında içinde/dışında içeri/dışarı yakın/uzak sol/sağ solda/sağda önce/sonra erken/geç dün/bugün bugün/yarın dün/yarın sık/nadiren çok/az büyük/küçük iyi/kötü yeni/eski genç/yaşlı uzun/kısa sıcak/soğuk pahalı/ucuz kolay/zor hızlı/yavaş dolu/boş temiz/kirli açık/kapalı",
  ),
  sr: list(
    "iznad/ispod ispred/iza unutra/napolju,napolje blizu/daleko levo,lijevo/desno gore/dole,dolje pre,prije/posle,poslije rano/kasno juče,jučer/danas danas/sutra juče,jučer/sutra uvek,uvijek/nikad,nikada često/retko,rijetko više/manje mnogo,puno/malo velik*/mal* dobar,dobr*/loš* nov*,mlad*/star* dug*,dugačak,dugačk*/kratak,kratk* visok*/nizak,nisk* topao,topl*,vruć*/hladan,hladn* skupi,skupa,skupo,skupe/jeftin* lak*/težak,tešk* brz*/spor* pun*/prazan,prazn* čist*/prljav* otvoren*/zatvoren* prv*/poslednj*,posljednj* s,sa/bez",
  ),
  // Japanese and Chinese sentences have no spaces, so they make no «Найди ошибку» task.
  ja: [],
  ko: list(
    "위,위에/아래,아래에,밑,밑에 앞,앞에/뒤,뒤에 안,안에/밖,밖에 왼쪽,왼쪽에/오른쪽,오른쪽에 전에/후에 어제/오늘 오늘/내일 어제/내일 자주/가끔 많이/조금 커요/작아요 좋아요/나빠요 비싸요/싸요 길어요/짧아요 더워요/추워요 어려워요/쉬워요 빨라요/느려요",
  ),
  zh: [],
};

/** A word as the pairs write it: lower case, one kind of apostrophe, Serbian in Latin letters. */
function listed(word: string, language: LanguageCode): string {
  const written = word.normalize("NFC").toLowerCase().replaceAll("’", "'");
  return language === "sr" ? cyrillicToLatin(written) : written;
}

/** The forms of one side of a pair. */
const formsOf = (side: string, language: LanguageCode) =>
  side
    .split(",")
    .flatMap((word) =>
      word.endsWith("*") ? ENDINGS[language]!.map((end) => word.slice(0, -1) + end) : [word],
    );

/** Whether the two words stand on the two sides of one pair of opposites. */
export function areOpposites(one: string, other: string, language: LanguageCode): boolean {
  const [a, b] = [listed(one, language), listed(other, language)];
  return OPPOSITES[language].some((pair) => {
    const [first, second] = pair.split("/").map((side) => formsOf(side, language));
    return (
      (first!.includes(a) && second!.includes(b)) || (first!.includes(b) && second!.includes(a))
    );
  });
}

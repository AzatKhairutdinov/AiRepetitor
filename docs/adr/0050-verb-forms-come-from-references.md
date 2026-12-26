# Verb forms come from references and fixed rules

The app will show a table of the forms of a verb. A wrong form must not reach the Learner. So the forms come from dictionaries and fixed rules. No model writes a form or confirms a form. This record names the sources for each language. It was compared and measured on 2026-12-25. It changes no code.

**Licence rule.** The code stays under PolyForm Noncommercial 1.0.0 (`LICENSE`). Data from a source keeps the licence of that source. We keep the data apart from the code, with its licence text. A table that we make from a share-alike source has the same licence as that source. PolyForm terms do not cover the data. «Fits» in this record means that the app can use and share the data in this way. A source under GPL or AGPL does not fit without a decision of a person.

**Sources for each language.**

| Language   | Button | Main source                         | Second way                                            |
| ---------- | ------ | ----------------------------------- | ----------------------------------------------------- |
| Spanish    | yes    | Wiktionary                          | FreeLing Spanish dictionary                           |
| Serbian    | yes    | srLex 1.3                           | Wiktionary, then the model rule for verbs on `-irati` |
| English    | yes    | Wiktionary                          | AGID                                                  |
| French     | yes    | Wiktionary                          | Lefff, from FreeLing                                  |
| German     | yes    | Wiktionary                          | Morphy, from FreeLing                                 |
| Italian    | yes    | Wiktionary                          | Morph-it!, from FreeLing                              |
| Portuguese | yes    | Wiktionary                          | MorphoBr                                              |
| Turkish    | yes    | Wiktionary                          | UniMorph Turkish, then fixed rules                    |
| Japanese   | yes    | JMdict (verb class) and fixed rules | Wiktionary                                            |
| Korean     | yes    | Wiktionary                          | Rules of model verbs and a list of irregular verbs    |
| Chinese    | no     | none                                | none                                                  |

**Chinese gets no button.** A Chinese verb does not change its form. Separate words such as 了, 着 and 过 show time and aspect. A table of forms would show the same word in each cell.

**Licences of the sources.**

| Source                                              | Version that we compared   | Licence                  | Fits PolyForm Noncommercial      |
| --------------------------------------------------- | -------------------------- | ------------------------ | -------------------------------- |
| [Wiktionary][wikt], as the [kaikki.org][kk] extract | data of 2026-10-31         | CC BY-SA 4.0 (also GFDL) | yes, the data stays CC BY-SA 4.0 |
| [srLex][srlex]                                      | 1.3                        | CC BY-SA 4.0             | yes, the data stays CC BY-SA 4.0 |
| [AGID][agid]                                        | 2016.01.19                 | AGID permissive licence  | yes, with the notice             |
| [JMdict][jmdict]                                    | current file of 2026-12-25 | CC BY-SA 4.0 (EDRDG)     | yes, the data stays CC BY-SA 4.0 |
| [FreeLing][freeling] Spanish dictionary             | commit `0bae6b7f6d`        | LGPL-LR                  | yes, the data stays LGPL-LR      |
| FreeLing French dictionary (Lefff)                  | commit `0bae6b7f6d`        | LGPL-LR                  | yes, the data stays LGPL-LR      |
| FreeLing German dictionary (Morphy)                 | commit `0bae6b7f6d`        | CC BY-SA 3.0             | yes, the data stays CC BY-SA 3.0 |
| FreeLing Italian dictionary (Morph-it!)             | commit `0bae6b7f6d`        | CC BY-SA 3.0             | yes, the data stays CC BY-SA 3.0 |
| [MorphoBr][morphobr]                                | commit `ccd83dbaf6`        | Apache 2.0               | yes, with the licence copy       |
| [UniMorph Turkish][unimorph]                        | commit `6c179ace7d`        | CC BY-SA 3.0             | yes, the data stays CC BY-SA 3.0 |

The licence of FreeLing differs from file to file. Its `COPYING` file lists them. The code of FreeLing is AGPL, and we do not use it. Its Portuguese dictionary is GPL 3, so we do not use it.

**Credits.** The window shows one small line at the bottom. It names the sources of the table that is open. A link in that line opens a page with the full credits and licences.

CC BY-SA 4.0 asks, in section 3(a), to "retain the following if it is supplied by the Licensor": "identification of the creator(s)", "a copyright notice", "a notice that refers to this Public License", "a notice that refers to the disclaimer of warranties" and "a URI or hyperlink to the Licensed Material". It also asks to "indicate if You modified the Licensed Material" and to "indicate the Licensed Material is licensed under this Public License". Section 3(a)(2) allows "any reasonable manner based on the medium". The credits are:

- "Verb forms: Wiktionary contributors, <https://en.wiktionary.org/>, through kaikki.org. Licence CC BY-SA 4.0, <https://creativecommons.org/licenses/by-sa/4.0/>. We changed the data. No warranty."
- "Verb forms: Nikola Ljubešić, Inflectional lexicon srLex 1.3, <http://hdl.handle.net/11356/1233>. Licence CC BY-SA 4.0, <https://creativecommons.org/licenses/by-sa/4.0/>. We changed the data. No warranty."

EDRDG asks to "acknowledge the usage and source of the files". For a dictionary on a web page, "the acknowledgement must be made on each screen display". Its sample text, for JMdict only, is:

- "This site uses the JMdict/EDICT dictionary files. These files are the property of the Electronic Dictionary Research and Development Group, and are used in conformance with the Group's licence." The names link to <https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project> and <https://www.edrdg.org/edrdg/licence.html>.

LGPL-LR says: "You must give prominent notice with each copy of the package that the Linguistic Resource is used in it and that the Linguistic Resource and its use are covered by this License. You must supply a copy of this License." The notices are:

- "This app uses the Spanish dictionary of FreeLing, from the Spanish Resource Grammar (IULA, Universitat Pompeu Fabra). This resource and its use are covered by the Lesser General Public License For Linguistic Resources."
- "This app uses Lefff, by Benoît Sagot (INRIA, Université Paris 7), through FreeLing. This resource and its use are covered by the Lesser General Public License For Linguistic Resources."

CC BY-SA 3.0 asks, in section 4(c), to "keep intact all copyright notices for the Work" and to give "the name of the Original Author", "the title of the Work" and "the URI". For a changed work, it asks for "a credit identifying the use of the Work in the Adaptation". Section 4(a) asks for "a copy of, or the Uniform Resource Identifier (URI) for," the licence. The credits are:

- "Morphy, <http://www.wolfganglezius.de/doku.php?id=cl:morphy>, by Daniel Naber, <http://www.danielnaber.de/morphologie>, through FreeLing. Licence CC BY-SA 3.0, <https://creativecommons.org/licenses/by-sa/3.0/>. We changed the data. No warranty."
- "Morph-it!, Copyright (C) 2004-2007 Marco Baroni and Eros Zanchetta, <https://docs.sslmit.unibo.it/doku.php?id=resources:morph-it>, through FreeLing. Licence CC BY-SA 3.0, <https://creativecommons.org/licenses/by-sa/3.0/>. We changed the data. No warranty."
- "UniMorph Turkish, <https://github.com/unimorph/tur>. Licence CC BY-SA 3.0, <https://creativecommons.org/licenses/by-sa/3.0/>. We changed the data. No warranty."

AGID asks that this notice appears "in supporting documentation". It does not ask for a line on the screen:

> Copyright 2000-2014 by Kevin Atkinson. Permission to use, copy, modify, distribute and sell this database, the associated scripts, the output created from the scripts and its documentation for any purpose is hereby granted without fee, provided that the above copyright notice appears in all copies and that both that copyright notice and this permission notice appear in supporting documentation. Kevin Atkinson makes no representations about the suitability of this array for any purpose. It is provided "as is" without express or implied warranty.

AGID takes its parts of speech from WordNet 1.6. So the page also keeps the Princeton notice from the AGID README file. MorphoBr asks for no line on the screen. We keep a copy of Apache 2.0 with its data.

**Frequent verbs.** The lists come from [Universal Dependencies][ud] treebanks. These are texts in which people marked each word. The treebanks are not form sources, so the coverage test is fair. A list is the 500 base forms that have the most words marked `VERB`. Equal counts go in the order of the letters. A list counts all three files of each treebank: train, dev and test. Later tests use these lists.

| Language   | Treebank and commit                   | Licence                 | Fits                            |
| ---------- | ------------------------------------- | ----------------------- | ------------------------------- |
| Spanish    | AnCora `3ea1f74722`, GSD `1b694f5c6b` | CC BY 4.0, CC BY-SA 4.0 | yes                             |
| Serbian    | SET `81798c1cf1`                      | CC BY-SA 4.0            | yes                             |
| English    | EWT `491be069d3`                      | CC BY-SA 4.0            | yes                             |
| French     | GSD `7110d4660b`                      | CC BY-SA 4.0            | yes                             |
| German     | GSD `f223fbc336`                      | CC BY-SA 4.0            | yes                             |
| Italian    | ISDT `155bd688b8`                     | CC BY-NC-SA 3.0         | yes, for noncommercial use only |
| Portuguese | Bosque `036da549f7`                   | CC BY-SA 4.0            | yes                             |
| Turkish    | Boğaziçi `09521f40c9`                 | CC BY-SA 4.0            | yes                             |
| Japanese   | GSD `c662dc96ed`                      | CC BY-SA 4.0            | yes                             |
| Korean     | GSD `e2f8773ea4`, Kaist `74e5160f76`  | CC BY-SA 4.0            | yes                             |

A file that holds a list starts with its credit: the name of the treebank, "Universal Dependencies contributors", the address, the licence and the fact that we changed the data. Three languages need one more step:

- Japanese: a base form that does not end as a verb gets する.
- Korean: the base form is the stem up to the verb ending mark (`xsv`), or the first verb stem, and then 다.
- Turkish: the base form gets the infinitive ending by vowel harmony.

**Spanish, 500 of 500.** Wiktionary has a full table for each verb. It marks a form that does not exist with a dash, and that cell has no line. The FreeLing dictionary has all 500 verbs. It lacks some cells of two of them. We compared 24,977 cells, and 24,974 agree. In the other three cells, Wiktionary is right.

**Serbian, 500 of 500.** srLex has a full set of forms for 495 verbs. It lacks `nadgledati`, `rezultirati`, `raspravljati`, `koordinirati` and `datirati`. Wiktionary has tables for four of them. The model rule of the verbs on `-irati` makes the table of `koordinirati`. Wiktionary has tables for 458 of the 500 verbs. We compared 6,356 cells with srLex, and 6,299 agree.

These fixed rules make the Serbian table. We checked the rule of the future against srLex on the 500 verbs, and all 2,814 compared cells agree.

- The table has Ekavian forms. The build drops a form with `je` or `ije` when the same cell has the form with `e`. It also drops a past participle on `-io` when the same cell has the form with `-eo`, such as `želio` beside `želeo`.
- Perfekat is the past participle and `sam, si, je, smo, ste, su`.
- Potencijal is the past participle and `bih, bi, bi, bismo, biste, bi`.
- The future of a verb on `-ti` is one word, such as `radiću`. It comes from srLex.
- When srLex has no future for such a verb, a rule makes it. The verb loses `-ti` and joins `ću, ćeš, će, ćemo, ćete, će`. A verb on `-sti` also changes `s` to `š`: `jesti` gives `ješću`, and `jesću` is wrong. srLex marks the future of `nemati` as an infinitive, so the rule makes it too.
- The future of a verb on `-ći` is two words: the infinitive and `ću, ćeš, će, ćemo, ćete, će`, such as `ići ću`.
- `biti`, `hteti` and `moći` have a fixed list of the forms to show. `moći` has no imperative.
- Latin and Cyrillic come from the transliteration in `libs/formats/src/serbian.ts`. A verb where two letters do not make one sound, such as `nadživeti`, goes on a list of exceptions.

**English, 500 of 500.** Wiktionary has the whole row for 496 verbs. AGID gives the missing forms of `speak`, `strike` and `be`. `beware` has no other forms, so its row has the base form only. Where both sources have a cell, they always share a form. A fixed rule makes each card from the row and the forms of `be`, `have` and `will`. A modal verb such as `can` gets no button, because most cards do not exist for it.

**Other languages with a button.** These counts show the verbs of each list that have no table in the main source. The second way or the fixed rules must fill a gap. A verb with no full table gets no button.

| Language   | Gaps | Notes                                                                        |
| ---------- | ---- | ---------------------------------------------------------------------------- |
| French     | 1    | `voilà`, which is not a verb                                                 |
| German     | 2    | `weiterempfehlen`, `eingeweiht`                                              |
| Italian    | 1    | `dimmi`, an error of the list                                                |
| Portuguese | 0    |                                                                              |
| Turkish    | 52   | many are errors of the list; the rest follow the regular rules               |
| Japanese   | 1    | `於く` in JMdict; Wiktionary alone lacks 44, mostly other spellings          |
| Korean     | 39   | 33 end in `하다` or `되다` and follow one rule; the list has some adjectives |

**Tenses and table shape.** A form is red when the regular model of its verb gives another form. A form that does not exist has no line.

Spanish, French, German, Italian, Portuguese, Turkish and Serbian have a table by person, one block for each tense. The screen shows each name in the language of the verb. An English word in the lists below stands for that name.

| Language   | Persons                                          | Tenses                                                                                                                                                                                                                | Head of the window        |
| ---------- | ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| Spanish    | yo, tú, él/ella, nosotros, vosotros, ellos/ellas | Presente, Pretérito perfecto, Pretérito indefinido, Pretérito imperfecto, Pluscuamperfecto, Futuro, the conditional, Subjuntivo presente, Subjuntivo imperfecto, Imperativo                                           | Gerundio · Participio     |
| French     | je, tu, il/elle, nous, vous, ils/elles           | Présent, Passé composé, Imparfait, Plus-que-parfait, the future simple, Conditionnel présent, Subjonctif présent, Impératif                                                                                           | Participes                |
| German     | ich, du, er/sie/es, wir, ihr, sie/Sie            | Präsens, Perfekt, Präteritum, Plusquamperfekt, the future I, Konjunktiv II, Imperativ                                                                                                                                 | Partizip II · haben, sein |
| Italian    | io, tu, lui/lei, noi, voi, loro                  | Presente, Passato prossimo, Imperfetto, Passato remoto, Trapassato prossimo, Futuro semplice, Condizionale presente, Congiuntivo presente, Congiuntivo imperfetto, Imperativo                                         | Gerundio · Participio     |
| Portuguese | eu, tu, ele/ela, nós, vós, eles/elas             | Presente, Pretérito perfeito, Pretérito imperfeito, Pretérito mais-que-perfeito composto, Futuro do presente, Futuro do pretérito, Presente do subjuntivo, Imperfeito do subjuntivo, Futuro do subjuntivo, Imperativo | Gerúndio · Particípio     |
| Turkish    | ben, sen, o, biz, the plural "you", onlar        | Şimdiki zaman, Geniş zaman, Görülen geçmiş zaman, Öğrenilen geçmiş zaman, Gelecek zaman, Gereklilik kipi, Dilek-şart kipi, Emir kipi                                                                                  | the infinitive            |
| Serbian    | ja, ti, on/ona/ono, mi, vi, oni/one/ona          | Prezent, Perfekat, the future, Potencijal, Imperativ                                                                                                                                                                  | Пара                      |

- The imperative has no `yo` form. Spanish shows `usted` and `ustedes` there. Serbian shows `ti`, `mi` and `vi` only.
- Portuguese shows the Brazilian form where Brazil and Portugal differ.

English, Japanese and Korean have a row of forms and then cards.

| Language | Row of forms                                        | Cards                                                                                            |
| -------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| English  | base, he/she/it form, past, past participle, `-ing` | Present Simple, Past Simple, Present Continuous, Present Perfect, Future Simple, Past Continuous |
| Japanese | 辞書形, ます形, ない形, て形, た形                  | 〜ます, 〜ました, 〜ません, 〜ませんでした, 〜てください, 〜ています                             |
| Korean   | 기본형, -아/어요, -았/었어요, -(으)ㄹ 거예요, -고   | 현재, 과거, 미래, 진행 (-고 있어요), 부정 (안), 부탁 (-(으)세요)                                 |

**Reflexive verbs.** The pronoun is part of each form.

- Spanish: Wiktionary has a full table for a verb that is always reflexive, such as `arrepentirse`. For a verb such as `ponerse`, a fixed rule adds the pronouns to the table of `poner`. The imperative takes the joined forms of the source, such as `ponte`.
- French, Italian, Portuguese and German: a fixed rule adds the pronouns and picks the helper verb of the past tenses.
- Serbian: a fixed rule adds `se`. The third person singular of Perfekat drops `je`: `smejao se`.
- Turkish: a reflexive verb is a separate verb with its own table. English, Japanese and Korean need no rule.

**The Serbian pair and genders.**

- The pair comes from the Wiktionary entry, which names the verb of the other aspect. For example, `raditi` names `uraditi`. srLex gives the forms of both verbs.
- Wiktionary names a partner for 318 of the 468 listed verbs that have an entry. Many verbs have no partner there. Then the head has no «Пара» line. No rule and no model guesses a partner.
- Perfekat and Potencijal show the masculine and the feminine form, such as `radio/radila` and `radili/radile`. srLex gives these participles.

**Verbs with two sets of forms.**

- Two meanings: the main source often has one entry for each meaning, such as the two verbs `lie` in English or `apostar` in Spanish. The Tutor picks the entry that fits the meaning of the saved word. The Tutor picks between entries only and writes no form. With no clear pick, the word gets no button. JMdict and Wiktionary separate meanings in this way. srLex does not, so for Serbian the entries of Wiktionary decide which srLex set belongs to which meaning.
- Two spellings or forms with one meaning: a fixed rule picks one. English takes the form that AGID lists first, such as `learned`. Serbian takes the form that Wiktionary also has. When Wiktionary has both or neither, Serbian takes the form with the higher count in srLex.

**When the two ways disagree.** The main source wins. The build writes each difference to a report. A developer corrects a wrong form of the main source in a list in the repository. A verb that the main source lacks takes the second way.

**How the data reaches the background job.** A request never reads a large data set. The Workers free plan gives 10 ms of processor time and 128 MB of memory.

1. A build command in the repository gets each source at the version that this record names. It uses Node only.
2. The command writes one small JSON file for each group of verbs. It puts the files into the file storage of the app (`apps/api/src/shared/storage.ts`), under a folder for each language. This storage is Garage in production ([ADR 0014](0014-garage-file-storage.md)).
3. The background job reads the one file that holds the verb. It applies the rules and saves the table in D1.
4. A request reads only the saved table.

The task that builds this picks the size of a group. It must keep the job step inside the limit of the free plan. Loading the files into production is a step of the operator.

**Dependencies.** No source needs a new package dependency. A person approves each new dependency, so a later task that wants one must name it first.

**Considered options:**

- A model writes the table and a second model checks it. Rejected: a model can write a wrong form, and the check can agree with it.
- The npm libraries `spanish-verbs`, `french-verbs`, `german-verbs`, `italian-verbs` and `english-verbs-helper` (Apache 2.0). Rejected: each is a new dependency and covers one language. The record takes the dictionaries directly.
- `@jirimracek/conjugate-esp` (MIT), `kamiya-codec` (Unlicense) and `compromise` (MIT), which make forms by rules. Rejected: each is a new dependency, and the sources above can test our own rules.
- `verbecc` (LGPL 3) and `mlconjug3` (MIT). Rejected: they are Python, and they guess unknown verbs with machine learning.
- Apertium dictionaries. Rejected: their GPL licence does not fit without a decision of a person.
- Frequency lists from film subtitles or from srLex counts. Rejected: the source under test would then help to make its own test.
- The files of the sources in git or in the Worker bundle. Rejected: they are large, and a Worker bundle has a size limit.

**Consequences:**

- The task that builds the window also builds the page with the full credits and licences.
- EDRDG asks a web dictionary to update its JMdict data at least once a month. The Japanese build needs this routine.
- kaikki.org replaces its files. The build keeps the copy that it used.
- A change of a source version runs the coverage test on the lists again.
- The Serbian treebank is small. The last verbs of its list appear three times.
- The counts in this record come from one-time scripts that are not in the repository. The coverage test of a later task replaces them.

[wikt]: https://en.wiktionary.org/wiki/Wiktionary:Copyrights
[kk]: https://kaikki.org/dictionary/
[srlex]: http://hdl.handle.net/11356/1233
[agid]: https://github.com/en-wl/wordlist/tree/master/agid
[jmdict]: https://www.edrdg.org/edrdg/licence.html
[freeling]: https://github.com/TALP-UPC/FreeLing/blob/master/COPYING
[morphobr]: https://github.com/LR-POR/MorphoBr
[unimorph]: https://github.com/unimorph/tur
[ud]: https://universaldependencies.org/

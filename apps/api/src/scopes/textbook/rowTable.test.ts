import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

import type { RowsGroup } from "@airepetitor/formats/verbs";
import { describe, expect, it } from "vitest";

import { ROW_RULES, type RowCode, japaneseTable, regularRows, rowSets } from "./rowTable.ts";
import { verbLanguage } from "./verbLanguages.ts";

// The 500 most frequent verbs of each language, in the order of their frequency, each with its sets
// of forms as `scripts/build-verbs.ts --sample` writes them. Each file holds the credits of the list
// and the forms.
const read = (language: RowCode) => {
  const data = readFileSync(`${import.meta.dirname}/frequentVerbs.${language}.json.gz`);
  return (JSON.parse(gunzipSync(data).toString()) as { verbs: RowsGroup }).verbs;
};
const VERBS = { ja: read("ja"), ko: read("ko") };

const table = (language: RowCode, verb: string) =>
  rowSets(language, verb, VERBS[language])[0]!.table;

/** The verbs that the sources give no full set of forms; the decision record names them (ADR 0052). */
const NO_REQUEST = "부탁 (-(으)세요)";
const GAPS: Record<RowCode, string[]> = {
  ja: ["於く: no table"],
  ko: [
    `있다: ${NO_REQUEST}`,
    `못하다: ${NO_REQUEST}`,
    `먹다: ${NO_REQUEST}`,
    "갖다: -아/어요; -았/었어요; -(으)ㄹ 거예요; -고; 현재; 과거; 미래; 진행 (-고 있어요); 부정 (안)",
    `않다: ${NO_REQUEST}`,
    `모르다: ${NO_REQUEST}`,
    `죽다: ${NO_REQUEST}`,
    `미치다: ${NO_REQUEST}`,
    "벗어나다: no table",
    "싶다: no table",
    "힘들다: no table",
    "충족시키다: no table",
    "내세우다: no table",
    "변화시키다: no table",
    "자리잡다: no table",
  ],
};

describe.each(Object.keys(GAPS) as RowCode[])(
  "the forms of the most frequent verbs: %s",
  (language) => {
    const listed = Object.keys(VERBS[language]);

    it("lists each of the 500 verbs that has a gap", () => {
      expect(listed).toHaveLength(500);
      const notFull = listed.flatMap((verb) => {
        const sets = rowSets(language, verb, VERBS[language]);
        if (!sets.length) return [`${verb}: no table`];
        return sets.flatMap((one) => (one.missing ? [`${verb}: ${one.missing}`] : []));
      });
      expect(notFull).toEqual(GAPS[language]);
    });
  },
);

describe("the shape of Japanese and Korean", () => {
  it("has the row of forms and the cards of a Japanese verb", () => {
    const forms = table("ja", "行く");
    expect(Object.keys(ROW_RULES.ja.row).map((row) => forms[row]![0])).toEqual([
      "行く",
      "行きます",
      "行かない",
      "行って",
      "行った",
    ]);
    expect(Object.keys(ROW_RULES.ja.cards).map((row) => forms[row]![0])).toEqual([
      "行きます",
      "行きました",
      "行きません",
      "行きませんでした",
      "行ってください",
      "行っています",
    ]);
    // «行って» is not what the ending gives.
    expect(regularRows("ja", "行く", forms).te).toEqual(["行いて"]);
  });

  it("reads the Japanese classes with their own rules", () => {
    expect(japaneseTable("ある", "v5r-i")).toMatchObject({
      nai: ["ない"],
      request: ["-"],
      progressive: ["-"],
    });
    expect(japaneseTable("来る", "vk")).toMatchObject({ masu: ["来ます"], te: ["来て"] });
    expect(japaneseTable("勉強する", "vs-i")).toMatchObject({ nai: ["勉強しない"] });
    expect(japaneseTable("くださる", "v5aru")).toMatchObject({ masu: ["くださいます"] });
    expect(japaneseTable("感ずる", "vz")).toMatchObject({ te: ["感じて"] });
  });

  it("has the row of forms and the cards of a Korean verb", () => {
    const forms = table("ko", "듣다");
    expect(Object.keys(ROW_RULES.ko.row).map((row) => forms[row]![0])).toEqual([
      "듣다",
      "들어요",
      "들었어요",
      "들을 거예요",
      "듣고",
    ]);
    expect(forms.negative).toEqual(["안 들어요"]);
    expect(forms.progressive).toEqual(["듣고 있어요"]);
    expect(regularRows("ko", "듣다", forms).polite).toEqual(["듣어요"]);
  });

  it("puts «안» after the noun and gives no line to a form that does not exist", () => {
    expect(table("ko", "공부하다").negative).toEqual(["공부 안 해요"]);
    expect(table("ko", "알다")).toMatchObject({ negative: ["-"], progressive: ["-"] });
  });

  it("makes a «N하다» verb that no source has by its rule", () => {
    expect(rowSets("ko", "요리하다", {})[0]).toMatchObject({
      source: "rules",
      missing: "",
      table: { negative: ["요리 안 해요"] },
    });
  });
});

describe("the form in an example", () => {
  it("finds a German form that the sentence writes apart", () => {
    const { find } = verbLanguage("de")!;
    expect(find("Ich habe das Buch gekauft.", "habe gekauft", "perfect")).toMatchObject({
      0: "gekauft",
    });
    expect(find("Ich habe das Buch.", "habe gekauft", "perfect")).toBeNull();
  });

  it("finds a Japanese form in a text with no spaces", () => {
    const { find } = verbLanguage("ja")!;
    expect(find("学校へ行きます。", "行きます", "polite")).toMatchObject({ index: 3 });
    expect(find("行きませんでした。", "行きません", "negative")).toBeNull();
  });

  it("has no rules for Chinese, whose verbs do not change", () => {
    expect(verbLanguage("zh")).toBeUndefined();
  });
});

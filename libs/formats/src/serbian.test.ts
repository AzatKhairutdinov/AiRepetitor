import { describe, expect, it } from "vitest";
import { cyrillicToLatin, latinToCyrillic } from "./serbian.ts";

describe("cyrillicToLatin", () => {
  it("writes each letter in Latin, keeps the case and leaves other letters", () => {
    expect(cyrillicToLatin("Љубав, ЏЕМПЕР и ће")).toBe("Ljubav, DžEMPER i će");
    expect(cyrillicToLatin("voda — мы")).toBe("voda — mы");
  });
});

describe("latinToCyrillic", () => {
  it("writes «lj», «nj» and «dž» as one letter and keeps the case", () => {
    expect(latinToCyrillic("Ljubav, njiva i DŽEMPER")).toBe("Љубав, њива и ЏЕМПЕР");
  });

  it("keeps two letters where a prefix ends before the second one", () => {
    expect(latinToCyrillic("nadživeti, Injekcija, konjugacija i odžalovati")).toBe(
      "надживети, Инјекција, конјугација и оджаловати",
    );
    expect(latinToCyrillic("odžak i konj")).toBe("оџак и коњ");
  });

  it("leaves Russian text as it is", () => {
    expect(latinToCyrillic("voda — вода")).toBe("вода — вода");
  });
});

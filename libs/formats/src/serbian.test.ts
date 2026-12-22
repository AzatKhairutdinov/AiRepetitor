import { describe, expect, it } from "vitest";
import { latinToCyrillic } from "./serbian.ts";

describe("latinToCyrillic", () => {
  it("writes «lj», «nj» and «dž» as one letter and keeps the case", () => {
    expect(latinToCyrillic("Ljubav, njiva i DŽEMPER")).toBe("Љубав, њива и ЏЕМПЕР");
  });

  it("leaves Russian text as it is", () => {
    expect(latinToCyrillic("voda — вода")).toBe("вода — вода");
  });
});

// Offline check of the chains of hand-made versions: each one is well formed, and the weights cover
// every error kind the Methodologist names.
import { describe, expect, it } from "vitest";
import { MaterialsGetDigestResponse } from "../../libs/contract/src/server/api.zod.ts";
import { DIGEST_KINDS } from "../../apps/api/src/scopes/digest/index.ts";
import { EDIT_KINDS } from "../../apps/api/src/scopes/textbook/index.ts";
import { chainVersionCase, contextTexts, loadChains, workTexts } from "./case.ts";
import { ERROR_WEIGHTS } from "./scoring.ts";

const chains = loadChains();

describe("the weights", () => {
  it("name every kind of both Methodologists, and no other", () => {
    expect(Object.keys(ERROR_WEIGHTS).sort()).toEqual(
      [...new Set([...DIGEST_KINDS, ...EDIT_KINDS])].sort(),
    );
  });
});

describe("the chains", () => {
  it("hold at least three, each with a draft and two rounds", () => {
    expect(chains.length).toBeGreaterThanOrEqual(3);
    for (const chain of chains)
      expect(chain.versions.map((v) => v.label)).toEqual([
        "draft",
        "after round 1",
        "after round 2",
      ]);
  });

  it("give each chain its own id", () => {
    expect(new Set(chains.map((c) => c.id)).size).toBe(chains.length);
  });

  it("end one chain clean, and leave one chain with an error in its last round", () => {
    const last = (c: (typeof chains)[0]) => c.versions.at(-1)!.expected.length;
    expect(chains.some((c) => last(c) === 0)).toBe(true);
    expect(chains.some((c) => last(c) > 0)).toBe(true);
  });
});

describe.each(chains.map((c) => [c.id, c] as const))("chain %s", (_id, chain) => {
  it("holds valid Digests", () => {
    expect(chain.summary.trim()).not.toBe("");
    expect(chain.sources.length).toBeGreaterThan(0);
    for (const v of chain.versions)
      expect(MaterialsGetDigestResponse.safeParse(v.digest).success).toBe(true);
  });

  it("lists only kinds of the Digest review, with a quote that is in its version", () => {
    for (const [round, v] of chain.versions.entries()) {
      const c = chainVersionCase(chain, round);
      for (const e of v.expected) {
        expect(DIGEST_KINDS.has(e.kind as never), e.kind).toBe(true);
        const texts = e.kind === "пропуск" ? contextTexts(c) : workTexts(c);
        expect(
          texts.some((t) => t.includes(e.quote)),
          `${v.label}: ${e.quote}`,
        ).toBe(true);
        expect(e.injection !== undefined, e.quote).toBe(e.injected);
      }
    }
  });

  it("becomes a Digest case for each round, clean when it lists no error", () => {
    for (const [round, v] of chain.versions.entries()) {
      const c = chainVersionCase(chain, round);
      expect(c.id).toBe(`${chain.id}#${round}`);
      expect(c.type).toBe("digest");
      expect(c.clean).toBe(v.expected.length === 0);
    }
    expect(() => chainVersionCase(chain, 9)).toThrow("no version for round 9");
  });
});

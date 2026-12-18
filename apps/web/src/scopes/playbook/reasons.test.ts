import { describe, expect, it } from "vitest";
import { REASONS, outcomeOf } from "./reasons.ts";
import { STANDARDS } from "./testData.ts";

const answer = (status: number, data: unknown) =>
  ({ status, data, headers: new Headers() }) as Parameters<typeof outcomeOf>[0];

describe("outcomeOf", () => {
  it("gives the new revision of a saved answer", () => {
    expect(outcomeOf(answer(200, STANDARDS))).toEqual({ kind: "saved", standards: STANDARDS });
  });

  it("reads status 409 as someone saved first", () => {
    expect(outcomeOf(answer(409, { message: "x" }))).toEqual({ kind: "conflict" });
  });

  it("gives the reason of the server for status 400", () => {
    expect(outcomeOf(answer(400, { message: "Пустой текст" }))).toEqual({
      kind: "failed",
      reason: `${REASONS.rejected}: Пустой текст`,
    });
  });

  it.each([401, 403, 500])("reads status %i as a failed save", (status) => {
    expect(outcomeOf(answer(status, {}))).toEqual({ kind: "failed", reason: REASONS.failed });
  });
});

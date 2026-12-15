import { describe, expect, it } from "vitest";
import { decideWorkerBuild } from "./worker.ts";

const tree = (n: number) => n.toString(16).padStart(40, "0");

describe("decideWorkerBuild", () => {
  it("builds when the worker code changed", () => {
    expect(decideWorkerBuild({ oldTree: tree(1), newTree: tree(2), installed: true })).toEqual({
      build: true,
      reason: "the worker code changed",
    });
  });

  it("does not build when the code is the same and the program exists", () => {
    expect(decideWorkerBuild({ oldTree: tree(1), newTree: tree(1), installed: true })).toEqual({
      build: false,
      reason: "the worker code did not change",
    });
  });

  it("builds when the program is missing, even if the code is the same", () => {
    const decision = decideWorkerBuild({ oldTree: tree(1), newTree: tree(1), installed: false });
    expect(decision.build).toBe(true);
    expect(decision.reason).toContain("not installed");
  });

  it("builds when there is no running release to compare with", () => {
    const decision = decideWorkerBuild({ oldTree: "", newTree: tree(1), installed: true });
    expect(decision.build).toBe(true);
    expect(decision.reason).toContain("running release");
  });

  it("builds when the commit has no worker folder", () => {
    expect(decideWorkerBuild({ oldTree: tree(1), newTree: "", installed: true }).build).toBe(true);
  });
});

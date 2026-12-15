import { describe, expect, it } from "vitest";
import { checkRunState, decide, parseList, parseRemote, releasesToRemove } from "./deploy.ts";
import type { CheckState } from "./deploy.ts";

const sha = (n: number) => n.toString(16).padStart(40, "0");

describe("parseRemote", () => {
  it.each([
    "https://github.com/AzatKhairutdinov/AiRepetitor.git",
    "https://github.com/AzatKhairutdinov/AiRepetitor",
    "git@github.com:AzatKhairutdinov/AiRepetitor.git",
    "ssh://git@github.com/AzatKhairutdinov/AiRepetitor.git\n",
  ])("reads the owner and the repository of %j", (url) => {
    expect(parseRemote(url)).toEqual({ owner: "AzatKhairutdinov", repo: "AiRepetitor" });
  });

  it("gives nothing for a host that is not GitHub", () => {
    expect(parseRemote("https://example.com/o/r.git")).toBeUndefined();
  });
});

describe("checkRunState", () => {
  const run = (id: number, status: string, conclusion: string | null) => ({
    id,
    name: "check",
    status,
    conclusion,
  });

  it("is success when the check run finished green", () => {
    expect(checkRunState({ check_runs: [run(1, "completed", "success")] })).toBe("success");
  });

  it("is failed when the check run finished with anything but success", () => {
    for (const conclusion of ["failure", "cancelled", "skipped", "timed_out"]) {
      expect(checkRunState({ check_runs: [run(1, "completed", conclusion)] })).toBe("failed");
    }
  });

  it("is pending while the check run is queued or running", () => {
    expect(checkRunState({ check_runs: [run(1, "queued", null)] })).toBe("pending");
    expect(checkRunState({ check_runs: [run(1, "in_progress", null)] })).toBe("pending");
  });

  it("is none when there is no check run or the answer is not what GitHub sends", () => {
    expect(checkRunState({ total_count: 0, check_runs: [] })).toBe("none");
    expect(checkRunState({ message: "Not Found" })).toBe("none");
    expect(checkRunState(null)).toBe("none");
  });

  it("looks only at the newest run when the check ran again", () => {
    const runs = [run(9, "completed", "success"), run(3, "completed", "failure")];
    expect(checkRunState({ check_runs: runs })).toBe("success");
    expect(checkRunState({ check_runs: runs.reverse() })).toBe("success");
    expect(
      checkRunState({ check_runs: [run(3, "completed", "success"), run(9, "queued", null)] }),
    ).toBe("pending");
  });
});

describe("parseList", () => {
  it("takes the first word of each line and skips blank and comment lines", () => {
    expect(parseList(`${sha(1)} 2026-12-15T10:00:00Z\n\n# note\n${sha(2)}\n`)).toEqual([
      sha(1),
      sha(2),
    ]);
  });

  it("gives nothing for an empty file", () => {
    expect(parseList("")).toEqual([]);
  });
});

describe("decide", () => {
  const input = (state: CheckState, extra: { deployed?: string[]; failed?: string[] } = {}) => ({
    head: sha(5),
    deployed: extra.deployed ?? [],
    failed: extra.failed ?? [],
    checkState: async () => state,
  });

  it("deploys a commit whose check is green and that is new", async () => {
    expect((await decide(input("success"))).deploy).toBe(true);
  });

  it.each(["failed", "pending", "none"] as const)(
    "does not deploy when the check is %s",
    async (state) => {
      expect((await decide(input(state))).deploy).toBe(false);
    },
  );

  it("does not deploy a commit that is deployed already, and does not ask GitHub", async () => {
    const decision = await decide({
      ...input("success", { deployed: [sha(5)] }),
      checkState: () => {
        throw new Error("GitHub must not be asked");
      },
    });
    expect(decision.deploy).toBe(false);
  });

  it("does not try a commit that failed before, and names the command to force it", async () => {
    const decision = await decide({
      ...input("success", { failed: [sha(5)] }),
      checkState: () => {
        throw new Error("GitHub must not be asked");
      },
    });
    expect(decision.deploy).toBe(false);
    expect(decision.reason).toContain(`mise run prod:deploy ${sha(5)}`);
  });

  it("passes on an error of GitHub, so the caller can try again later", async () => {
    await expect(
      decide({
        ...input("success"),
        checkState: () => Promise.reject(new Error("no network")),
      }),
    ).rejects.toThrow("no network");
  });
});

describe("releasesToRemove", () => {
  const names = [sha(6), sha(5), sha(4), sha(3), sha(2), sha(1)];

  it("keeps the 3 newest and removes the others", () => {
    expect(releasesToRemove(names, [sha(6), sha(5)])).toEqual([sha(3), sha(2), sha(1)]);
  });

  it("never removes the current or the previous release, even when they are old", () => {
    expect(releasesToRemove(names, [sha(2), sha(1)])).toEqual([sha(3)]);
  });

  it("removes nothing when there are 3 releases or fewer", () => {
    expect(releasesToRemove(names.slice(0, 3), [])).toEqual([]);
    expect(releasesToRemove([], [])).toEqual([]);
  });

  it("never returns a name that is not a full commit", () => {
    expect(releasesToRemove(["notes", "abc", ...names], [])).toEqual([sha(3), sha(2), sha(1)]);
  });
});

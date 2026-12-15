// Pure logic of `mise run prod:deploy`: what to deploy and which releases to keep.
// No file or network access here, so the tests can cover it; cli.ts does the reading and calls GitHub.

const KEEP_RELEASES = 3;
const COMMIT = /^[0-9a-f]{40}$/;

/** The state of the `check` run of one commit on GitHub. `none` means it has not started yet. */
export type CheckState = "success" | "pending" | "failed" | "none";

interface Decision {
  deploy: boolean;
  /** One plain sentence for the deploy log. */
  reason: string;
}

/** Owner and repository of a GitHub remote, as `https://github.com/o/r.git` or `git@github.com:o/r.git`. */
export function parseRemote(url: string): { owner: string; repo: string } | undefined {
  const match = /github\.com[/:]([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/.exec(url.trim());
  return match ? { owner: match[1]!, repo: match[2]! } : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Reads the answer of `GET /repos/<owner>/<repo>/commits/<sha>/check-runs?check_name=check`. */
export function checkRunState(body: unknown): CheckState {
  const runs = isRecord(body) && Array.isArray(body.check_runs) ? body.check_runs : [];
  // A re-run adds a run with a higher id; only the newest one counts.
  let latest: Record<string, unknown> | undefined;
  for (const run of runs) {
    if (!isRecord(run)) continue;
    if (!latest || Number(run.id ?? 0) >= Number(latest.id ?? 0)) latest = run;
  }
  if (!latest) return "none";
  if (latest.status !== "completed") return "pending";
  return latest.conclusion === "success" ? "success" : "failed";
}

/** The commit names in a state file: the first word of each line; blank lines and `#` lines are skipped. */
export function parseList(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#"))
    .map((line) => line.split(/\s+/)[0]!);
}

interface DecideInput {
  head: string;
  deployed: string[];
  failed: string[];
  /** Called only when it is needed, so a commit that is settled costs no call to GitHub. */
  checkState: () => Promise<CheckState>;
}

/** Whether the newest commit on main goes to production now. */
export async function decide(input: DecideInput): Promise<Decision> {
  const { head } = input;
  if (input.deployed.includes(head))
    return { deploy: false, reason: `${head} is deployed already` };
  if (input.failed.includes(head)) {
    return {
      deploy: false,
      reason: `${head} failed before; deploy it again with: mise run prod:deploy ${head}`,
    };
  }
  const state = await input.checkState();
  switch (state) {
    case "success":
      return { deploy: true, reason: `the check of ${head} is green` };
    case "pending":
      return { deploy: false, reason: `the check of ${head} is still running` };
    case "none":
      return { deploy: false, reason: `the check of ${head} has not started` };
    case "failed":
      return { deploy: false, reason: `the check of ${head} is not green` };
  }
}

/**
 * The releases to delete. Keeps the newest ones and every protected one (the current and the previous release).
 * Only folders named by a full commit are ever returned.
 */
export function releasesToRemove(newestFirst: string[], protectedNames: string[]): string[] {
  const commits = newestFirst.filter((name) => COMMIT.test(name));
  const keep = new Set([...protectedNames, ...commits.slice(0, KEEP_RELEASES)]);
  return commits.filter((name) => !keep.has(name));
}

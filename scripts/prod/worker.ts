// Pure logic of the worker step of `mise run prod:deploy`: does the extraction worker need a new build?
// No file or git access here, so the tests can cover it; deploy.sh reads the git trees and calls cli.ts.

interface WorkerInput {
  /** Git tree id of `apps/worker` in the running release. Empty when there is no running release or it has none. */
  oldTree: string;
  /** Git tree id of `apps/worker` in the commit that is deployed. */
  newTree: string;
  /** Whether the installed worker program exists. */
  installed: boolean;
}

interface WorkerDecision {
  build: boolean;
  /** One plain sentence for the deploy log. */
  reason: string;
}

/** Whether the deploy builds the worker. A tree id names the content of a folder, so equal ids mean no change. */
export function decideWorkerBuild(input: WorkerInput): WorkerDecision {
  if (!input.installed) return { build: true, reason: "the worker program is not installed" };
  if (input.newTree === "")
    return { build: true, reason: "the commit has no worker code to compare" };
  if (input.oldTree === "") {
    return { build: true, reason: "the running release has no worker code to compare" };
  }
  if (input.oldTree !== input.newTree) return { build: true, reason: "the worker code changed" };
  return { build: false, reason: "the worker code did not change" };
}

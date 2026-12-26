import { getTeamListFlowsQueryKey } from "@airepetitor/contract/react-query";
import { FLOWS, flowGraph } from "@airepetitor/flows";
import { expect, it } from "vitest";
import { matchScreen, show } from "../../screenshot/harness.tsx";
import { TeamFlows } from "./TeamFlows.tsx";

// Two diagrams are enough to show the page; every diagram adds a tall picture to the repository.
const SHOWN = FLOWS.slice(0, 2);
// The versions are data of the picture, as the API would send them: a new flow version keeps it.
const VERSIONS = [17, 3];

it("shows a diagram for each Processing scenario", async () => {
  show(<TeamFlows />, {
    inShell: true,
    seed: (put) =>
      put(getTeamListFlowsQueryKey(), {
        items: SHOWN.map((f, i) => ({ id: f.machine.id, title: f.title, version: VERSIONS[i]! })),
      }),
  });
  // The layout is made after the first draw: wait until every node is in place.
  const nodes = SHOWN.reduce((sum, f) => sum + flowGraph(f.machine).nodes.length, 0);
  await expect
    .poll(() => document.querySelectorAll(".react-flow__node").length, { timeout: 10_000 })
    .toBe(nodes);
  await matchScreen("team-flows");
});

// The map keeps up with the code. Every link to a file or folder of the repository must exist, and
// every Processing machine of libs/flows must appear in at least one view of the map.
// The view of a machine carries the tag `flow-<machine id>` (see processes.c4).
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { LikeC4 } from "likec4";
import { FLOWS } from "../libs/flows/src/registry.ts";

const WORKSPACE = fileURLToPath(new URL(".", import.meta.url));

interface MapLink {
  /** The element or the view that holds the link. */
  owner: string;
  title?: string;
  url: string;
  /** Absolute `file:` address of a repository path; undefined for a web link. */
  file?: string;
}

let links: MapLink[] = [];
let viewTags: Map<string, readonly string[]> = new Map();

beforeAll(async () => {
  const likec4 = await LikeC4.fromWorkspace(WORKSPACE, {
    graphviz: "wasm",
    logger: false,
    printErrors: false,
    throwIfInvalid: true,
  });
  const model = await likec4.computedModel();
  const toLink = (owner: string, link: { url: string; title?: string; relative?: string }) => ({
    owner,
    title: link.title,
    url: link.url,
    // A web link has no repository path; the test skips it.
    file: link.relative?.startsWith("file:") ? link.relative : undefined,
  });
  links = [
    ...[...model.elements()].flatMap((e) => e.links.map((l) => toLink(`element "${e.id}"`, l))),
    ...[...model.views()].flatMap((v) => v.links.map((l) => toLink(`view "${v.id}"`, l))),
    ...[...model.relationships()].flatMap((r) =>
      r.links.map((l) => toLink(`relationship "${r.id}"`, l)),
    ),
  ];
  viewTags = new Map([...model.views()].map((v) => [v.id, v.tags]));
}, 60_000);

describe("the map", () => {
  it("links only to files and folders that exist", () => {
    const missing = links
      .filter((l) => l.file && !existsSync(fileURLToPath(l.file)))
      .map((l) => `${l.owner}: link "${l.url}"${l.title ? ` («${l.title}»)` : ""} does not exist`);
    expect(missing, missing.join("\n")).toEqual([]);
  });

  it("has a view for every process machine", () => {
    const tagged = new Set([...viewTags.values()].flat());
    const withoutView = FLOWS.map((f) => f.machine.id)
      .filter((id) => !tagged.has(`flow-${id}`))
      .map((id) => `machine "${id}" is in no view: tag a view of the map with #flow-${id}`);
    expect(withoutView, withoutView.join("\n")).toEqual([]);
  });
});

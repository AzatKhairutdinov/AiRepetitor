// The code keeps up with the map. Every folder in `apps/api/src/scopes` and `apps/web/src/scopes` is
// named after a scope of the map (docs/adr/0011-scopes-and-layer-control.md). While no `scopes` folder
// exists, the test passes.
import { existsSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { LikeC4 } from "likec4";

const WORKSPACE = fileURLToPath(new URL(".", import.meta.url));
const REPOSITORY = fileURLToPath(new URL("..", import.meta.url));
const SCOPE_ROOTS = ["apps/api/src/scopes", "apps/web/src/scopes"];

/** The folders under the scope roots, as "apps/api/src/scopes/chat". */
function scopeFolders(root: string): string[] {
  return SCOPE_ROOTS.filter((dir) => existsSync(`${root}${dir}`)).flatMap((dir) =>
    readdirSync(`${root}${dir}`, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => `${dir}/${entry.name}`),
  );
}

/** One message for each folder whose name is not a scope id of the map. */
function foldersWithoutScope(folders: string[], scopeIds: ReadonlySet<string>): string[] {
  return folders
    .filter((folder) => !scopeIds.has(folder.slice(folder.lastIndexOf("/") + 1)))
    .map((folder) => `${folder} has no scope of that name in architecture/products.c4`);
}

let scopeIds = new Set<string>();

beforeAll(async () => {
  const likec4 = await LikeC4.fromWorkspace(WORKSPACE, {
    graphviz: "wasm",
    logger: false,
    printErrors: false,
    throwIfInvalid: true,
  });
  const model = await likec4.computedModel();
  // An element id is its path in the model ("learnerApp.chat"); the scope id is the last part.
  scopeIds = new Set(
    [...model.elements()]
      .filter((e) => e.kind === "scope")
      .map((e) => e.id.split(".").pop() ?? e.id),
  );
}, 60_000);

describe("the scope folders", () => {
  it("are all scopes of the map", () => {
    const strays = foldersWithoutScope(scopeFolders(REPOSITORY), scopeIds);
    expect(strays, strays.join("\n")).toEqual([]);
  });

  it("name a folder that the map does not know", () => {
    expect(foldersWithoutScope(["apps/api/src/scopes/chat"], scopeIds)).toEqual([]);
    expect(foldersWithoutScope(["apps/web/src/scopes/not-a-scope"], scopeIds)).toEqual([
      "apps/web/src/scopes/not-a-scope has no scope of that name in architecture/products.c4",
    ]);
  });
});

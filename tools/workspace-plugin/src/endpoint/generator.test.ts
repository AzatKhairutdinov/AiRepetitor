import { createTreeWithEmptyWorkspace } from "@nx/devkit/testing";
import { describe, expect, it } from "vitest";
import generator from "./generator.ts";

const door = "apps/api/src/scopes/chat/index.ts";

function workspace() {
  const tree = createTreeWithEmptyWorkspace();
  tree.write("specs/main.tsp", 'import "@typespec/http";\n');
  tree.write(door, 'export { postMessages } from "./chat.ts";\n');
  return tree;
}

describe("endpoint generator", () => {
  it("adds the operation, a stub function in the scope and its export from the door", async () => {
    const tree = workspace();
    await generator(tree, { name: "listLessons", route: "/lessons", scope: "chat" });
    expect(tree.read("specs/main.tsp", "utf8")).toContain("op listLessons(): ListLessonsResponse;");
    const stub = tree.read("apps/api/src/scopes/chat/listLessons.ts", "utf8")!;
    expect(stub).toContain("export async function listLessons(): Promise<ListLessonsResponse>");
    // The empty test workspace formats with Prettier's defaults, so the quotes are not fixed.
    const exports = tree.read(door, "utf8")!.trim().split("\n");
    expect(exports).toHaveLength(2);
    expect(exports[0]).toContain("postMessages");
    expect(exports[1]).toMatch(/^export \{ listLessons \} from ["']\.\/listLessons\.ts["'];$/);
  });

  it("fails and writes nothing when the scope folder does not exist", async () => {
    const tree = workspace();
    const before = tree.read("specs/main.tsp", "utf8");
    await expect(
      generator(tree, { name: "listLessons", route: "/lessons", scope: "nowhere" }),
    ).rejects.toThrow(/Scope "nowhere"/);
    expect(tree.read("specs/main.tsp", "utf8")).toBe(before);
    expect(tree.exists("apps/api/src/scopes/nowhere")).toBe(false);
  });

  it("fails when the operation or the function file already exists", async () => {
    const tree = workspace();
    await generator(tree, { name: "listLessons", route: "/lessons", scope: "chat" });
    await expect(
      generator(tree, { name: "listLessons", route: "/lessons", scope: "chat" }),
    ).rejects.toThrow(/already exists/);
    tree.write("apps/api/src/scopes/chat/other.ts", "");
    await expect(
      generator(tree, { name: "other", route: "/other", scope: "chat" }),
    ).rejects.toThrow(/other\.ts already exists/);
  });
});

import { createTreeWithEmptyWorkspace } from "@nx/devkit/testing";
import { describe, expect, it } from "vitest";
import generator from "./generator.ts";

async function generate(name: string) {
  const tree = createTreeWithEmptyWorkspace();
  await generator(tree, { name });
  return tree;
}

describe("app-web generator", () => {
  it("creates the web base: Tailwind, the token file and the shadcn setup", async () => {
    const tree = await generate("demo");
    for (const file of [
      "vite.config.ts",
      "components.json",
      "src/lib/utils.ts",
      "src/styles/tokens.css",
    ]) {
      expect(tree.exists(`apps/demo/${file}`), file).toBe(true);
    }
    expect(tree.read("apps/demo/vite.config.ts", "utf8")).toContain("tailwindcss()");
    expect(tree.read("apps/demo/src/main.tsx", "utf8")).toMatch(
      /import ["']\.\/styles\/tokens\.css["']/,
    );
    const pkg = JSON.parse(tree.read("apps/demo/package.json", "utf8")!);
    expect(pkg.name).toBe("@airepetitor/demo");
    expect(pkg.devDependencies).toHaveProperty("tailwindcss");
    expect(pkg.dependencies).toHaveProperty("tailwind-merge");
  });

  it("points the shadcn setup at the token file and the part folders", async () => {
    const tree = await generate("demo");
    const shadcn = JSON.parse(tree.read("apps/demo/components.json", "utf8")!);
    expect(shadcn.tailwind.css).toBe("src/styles/tokens.css");
    expect(shadcn.aliases.ui).toBe("@/components/ui");
    expect(tree.exists("apps/demo/src/styles/tokens.css")).toBe(true);
    expect(tree.read("apps/demo/tsconfig.json", "utf8")).toContain('"@/*"');
  });

  it("creates empty folders for the basic and the own parts", async () => {
    const tree = await generate("demo");
    expect(tree.children("apps/demo/src/components/ui")).toEqual([".gitkeep"]);
    expect(tree.children("apps/demo/src/components/kit")).toEqual([".gitkeep"]);
  });

  it("gives the token file the light values, the dark values and the shadcn names", async () => {
    const css = (await generate("demo")).read("apps/demo/src/styles/tokens.css", "utf8")!;
    expect(css).toContain("@media screen and (prefers-color-scheme: dark)");
    expect(css).toContain("--background: var(--surface);");
    expect(css).toContain("--color-primary: var(--primary);");
  });
});

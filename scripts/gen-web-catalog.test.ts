import { describe, expect, it } from "vitest";
import { buildCatalog } from "./gen-web-catalog.ts";

const group = (parts: { path: string; source: string }[]) => [{ title: "Own", dir: "kit", parts }];

describe("buildCatalog", () => {
  it("lists each part with its exports and the first JSDoc line", () => {
    const catalog = buildCatalog(
      group([
        {
          path: "b.tsx",
          source: "/**\n * Second part.\n * More words.\n */\nexport { B, type BProps };\n",
        },
        { path: "a.tsx", source: "/** First part. */\nexport function A() {}\n" },
      ]),
    );
    expect(catalog).toContain("## Own (`components/kit`)");
    expect(catalog).toContain("- `A` (`kit/a.tsx`): First part.");
    expect(catalog).toContain("- `B`, `BProps` (`kit/b.tsx`): Second part.");
    expect(catalog.indexOf("kit/a.tsx")).toBeLessThan(catalog.indexOf("kit/b.tsx"));
    expect(catalog).not.toContain("More words");
  });

  it("fails when a part has no JSDoc at the top", () => {
    const parts = [{ path: "bare.tsx", source: 'import x from "x";\nexport { X };\n' }];
    expect(() => buildCatalog(group(parts))).toThrow("bare.tsx has no description");
  });

  it("fails when the JSDoc is empty", () => {
    const parts = [{ path: "empty.tsx", source: "/** */\nexport { X };\n" }];
    expect(() => buildCatalog(group(parts))).toThrow("empty.tsx has no description");
  });
});

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { StudyArticle, StudyBlock, StudyMap, branchColors } from "./parts.tsx";

const html = renderToStaticMarkup;

const MAP = ["a", "b", "c", "d", "e", "f", "g", "h"].map((blockId) => ({
  blockId,
  title: `Ветка ${blockId}`,
}));

describe("branchColors", () => {
  it("gives the first seven branches seven different groups, g1 to g7", () => {
    const colors = branchColors(MAP.slice(0, 7), []);
    const blocks = [...colors.values()].map((g) => g.block);
    expect(blocks).toEqual([1, 2, 3, 4, 5, 6, 7].map((n) => `border-group-${n}`));
  });

  it("starts again at g1 after g7, and gives a block missing from the map the next free colour", () => {
    const colors = branchColors(MAP, ["z"]);
    expect(colors.get("h")).toBe(colors.get("a"));
    expect(colors.get("z")).toBe(colors.get("b"));
  });

  it("names every group in one class table, so Tailwind finds each class", () => {
    const colors = branchColors(MAP.slice(0, 7), []);
    for (const [i, group] of [...colors.values()].entries()) {
      const n = i + 1;
      expect(group.text).toBe(`text-group-${n}`);
      expect(group.trigger).toContain(`text-group-${n}`);
      expect(group.node).toContain(`border-group-${n}`);
    }
  });
});

describe("StudyMap", () => {
  it("colours each node with the class of its branch and writes no inline style", () => {
    const out = html(
      <StudyMap
        items={MAP.slice(0, 2)}
        colors={branchColors(MAP.slice(0, 2), [])}
        onSelect={() => {}}
      />,
    );
    expect(out).toContain("border-group-1");
    expect(out).toContain("border-group-2");
    expect(out).toContain('href="#study-a"');
    expect(out).not.toContain("style=");
  });
});

describe("StudyBlock", () => {
  const color = branchColors(MAP, []).get("c")!;
  const block = (open: boolean) =>
    html(
      <StudyBlock id="c" title="Правило" color={color} open={open} onToggle={() => {}}>
        <p>тело</p>
      </StudyBlock>,
    );

  it("shows its body under a heading button that says it is open", () => {
    const out = block(true);
    expect(out).toContain('id="study-c"');
    expect(out).toContain('aria-expanded="true"');
    expect(out).toContain("border-group-3");
    expect(out).toContain("тело");
    expect(out).toContain('data-state="open"');
  });

  it("keeps a folded body in the page and shows it again on paper", () => {
    const out = block(false);
    expect(out).toContain('aria-expanded="false"');
    expect(out).toContain("тело");
    expect(out).toContain("data-[state=closed]:hidden");
    expect(out).toContain("print:block!");
  });

  it("writes no inline style", () => {
    expect(block(true)).not.toContain("style=");
  });
});

describe("StudyArticle", () => {
  it("is light on paper: A4 text size, no width limit, colours kept", () => {
    const out = html(<StudyArticle aria-label="Конспект" />);
    expect(out).toContain("print:max-w-none");
    expect(out).toContain("print:text-[10.5pt]");
    expect(out).toContain("print:[print-color-adjust:exact]");
  });
});

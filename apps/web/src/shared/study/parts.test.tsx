import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { StudyArticle } from "./parts.tsx";

const html = renderToStaticMarkup;

describe("StudyArticle", () => {
  it("is light on paper: A4 text size, no width limit, colours kept", () => {
    const out = html(<StudyArticle aria-label="Конспект" />);
    expect(out).toContain("print:max-w-none");
    expect(out).toContain("print:text-[10.5pt]");
    expect(out).toContain("print:[print-color-adjust:exact]");
  });
});

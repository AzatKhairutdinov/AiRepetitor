import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { REASONS } from "./reasons.ts";
import { SaveBanner } from "./SaveBanner.tsx";
import { STANDARDS } from "./testData.ts";

const html = renderToStaticMarkup;
const noop = () => undefined;
const banner = (outcome: Parameters<typeof SaveBanner>[0]["outcome"]) =>
  html(<SaveBanner outcome={outcome} revision={4} onRetry={noop} onReload={noop} />);

describe("SaveBanner", () => {
  it("shows nothing before a save", () => {
    expect(banner(null)).toBe("");
  });

  it("shows the new revision number after a save", () => {
    expect(banner({ kind: "saved", standards: STANDARDS })).toContain("Ревизия 4");
  });

  it("asks the Team to reload the page when someone saved first", () => {
    const out = banner({ kind: "conflict" });
    expect(out).toContain("Кто-то сохранил раньше. Перезагрузите страницу.");
    expect(out).not.toContain("Повторить");
  });

  it("offers «Повторить» with the reason when the save fails", () => {
    const out = banner({ kind: "failed", reason: REASONS.failed });
    expect(out).toContain(REASONS.failed);
    expect(out).toContain("Повторить");
  });
});

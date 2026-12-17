import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { MaterialCost } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { VersionsTable } from "./VersionsTable.tsx";

const html = renderToStaticMarkup;

const versions: MaterialCost["versions"] = [
  { flow: "digest", round: 0, score: 9, accepted: false, chosen: false },
  { flow: "digest", round: 1, score: 3, accepted: false, chosen: true },
  { flow: "textbook", round: 0, score: 0, accepted: true, chosen: true },
];

describe("VersionsTable", () => {
  it("shows the flow, round, score and accepted state of each version under «Версии»", () => {
    const out = html(<VersionsTable versions={versions} />);
    expect(out).toContain(">Версии<");
    expect(out.match(/<tr/g)).toHaveLength(versions.length + 1);
    expect(out).toContain(">Конспект<");
    expect(out).toContain(">Учебник<");
    expect(out).toContain(">9<");
    expect(out).toContain(">да<");
    expect(out).toContain(">нет<");
  });

  it("marks the chosen versions and only them", () => {
    const out = html(<VersionsTable versions={versions} />);
    expect(out.match(/data-status="done"/g)).toHaveLength(2);
    expect(html(<VersionsTable versions={[versions[0]!]} />)).not.toContain('data-status="done"');
  });

  it("shows nothing for a Material without versions", () => {
    expect(html(<VersionsTable versions={[]} />)).toBe("");
  });
});

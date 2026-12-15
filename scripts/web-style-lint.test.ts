import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// The web style rules (.oxlintrc.json, apps/web/lint/web-style.js) run on a copy of the config in a
// temporary folder, over small files laid out like apps/web/src.
const root = resolve(import.meta.dirname, "..");
const dir = mkdtempSync(join(tmpdir(), "web-style-"));

interface Diagnostic {
  code: string;
  filename: string;
  message: string;
}

const files: Record<string, string> = {
  "screens/Clean.tsx": `import { Button } from "@/components/ui/button.tsx";
export const Clean = () => <Button className="p-4 hover:bg-group-1 print:hidden! group/x">Ok</Button>;`,
  "screens/Unknown.tsx": `export const A = () => <p className="bg-red-500 text-muted-foreground nope">x</p>;`,
  "screens/Arbitrary.tsx": `import { cn } from "@/lib/utils.ts";
export const A = ({ on }: { on: boolean }) => <p className={cn("p-[7px]", on && "[color:red]", "data-[state=open]:block")}>x</p>;`,
  "screens/Table.tsx": `const OWNER_CLASS = { a: "bg-red-500", b: "p-4" };
export const A = () => <p className={OWNER_CLASS.a}>x</p>;`,
  "screens/Colour.tsx": `export const A = () => <p className="bg-[#ff0000]" data-x="rgb(1 2 3)">Задача 5</p>;
export const B = \`#abc\`;`,
  "screens/Style.tsx": `import { Text } from "@/components/ui/text.tsx";
export const A = () => <><p style={{ margin: 0 }}>x</p><Text style={{ margin: 0 }}>y</Text></>;`,
  "screens/Raw.tsx": `export const A = () => <><button>a</button><input /><select /><textarea /><table /><dialog /></>;`,
  "components/kit/Raw.tsx": `export const A = () => <><button className="p-[7px] bg-red-500">a</button><table /></>;`,
  "components/kit/Style.tsx": `export const A = () => <div style={{ margin: 0 }}>x</div>;`,
  "components/ui/Everything.tsx": `export const A = () => <button style={{ margin: 0 }} className="p-[7px] bg-[#fff]">a</button>;`,
  "screens/Raw.test.tsx": `export const A = () => <button style={{ margin: 0 }}>#fff</button>;`,
};

let found: Diagnostic[];

beforeAll(() => {
  const config = JSON.parse(readFileSync(join(root, ".oxlintrc.json"), "utf8"));
  config.jsPlugins = [join(root, "apps/web/lint/web-style.js")];
  writeFileSync(join(dir, ".oxlintrc.json"), JSON.stringify(config));
  for (const [name, source] of Object.entries(files)) {
    const path = join(dir, "apps/web/src", name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, source);
  }
  let output: string;
  try {
    output = execFileSync(
      join(root, "node_modules/.bin/oxlint"),
      ["-c", ".oxlintrc.json", "-f", "json", "apps"],
      { cwd: dir, encoding: "utf8" },
    );
  } catch (error) {
    // Oxlint exits with 1 when it finds something; the report is on stdout.
    output = (error as { stdout: string }).stdout;
  }
  found = JSON.parse(output).diagnostics;
}, 60_000);

afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** The messages of the web style rules for one file, by rule. */
const of = (name: string, rule: string) =>
  found
    .filter((d) => d.filename.endsWith(`/${name}`) && d.code.includes(rule))
    .map((d) => d.message);

const quoted = (messages: string[]) => messages.map((m) => /^"([^"]*)"/.exec(m)?.[1]);

describe("web style rules", () => {
  it("pass a screen of theme classes, variants and marker classes", () => {
    expect(found.filter((d) => d.filename.endsWith("/Clean.tsx"))).toEqual([]);
  });

  it("fail a class the theme does not have", () => {
    expect(quoted(of("screens/Unknown.tsx", "known-classes"))).toEqual(["bg-red-500", "nope"]);
  });

  it("fail an arbitrary value, in cn too, and allow a data variant", () => {
    expect(quoted(of("screens/Arbitrary.tsx", "known-classes"))).toEqual([
      "p-[7px]",
      "[color:red]",
    ]);
  });

  it("read a table of classes named like a class list", () => {
    expect(quoted(of("screens/Table.tsx", "known-classes"))).toEqual(["bg-red-500"]);
  });

  it("fail a colour code in a string, a template and a class", () => {
    expect(of("screens/Colour.tsx", "no-colour-code")).toHaveLength(3);
  });

  it("fail inline style on a DOM element and on a part", () => {
    expect(of("screens/Style.tsx", "no-inline-style")).toHaveLength(2);
  });

  it("fail the six raw elements", () => {
    expect(of("screens/Raw.tsx", "no-raw-elements")).toHaveLength(6);
  });

  it("allow raw elements and any class in the own parts, but not inline style", () => {
    const own = found.filter((d) => d.filename.includes("/components/kit/"));
    expect(own.filter((d) => d.filename.endsWith("/Raw.tsx"))).toEqual([]);
    expect(own.map((d) => d.code)).toEqual([expect.stringContaining("no-inline-style")]);
  });

  it("allow everything in the basic parts and in tests", () => {
    expect(found.filter((d) => /\/(ui|Raw\.test)/.test(d.filename))).toEqual([]);
  });
});

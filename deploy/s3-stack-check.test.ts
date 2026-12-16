import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";

const read = (name: string) => readFileSync(join(import.meta.dirname, name), "utf8");
const stack = parse(read("compose.s3-check.yaml")) as {
  services: Record<string, { image: string; ports?: string[]; volumes?: string[] }>;
};
const production = parse(read("compose.yaml")) as typeof stack;

// The check is worth only as much as the stack is like production: nothing here may drift from it.
describe("the throwaway stack of the real-stack check", () => {
  it("runs the Garage and the Caddy versions of production", () => {
    expect(stack.services.garage!.image).toBe(production.services.garage!.image);
    expect(stack.services.caddy!.image).toBe(production.services.caddy!.image);
  });

  it("uses the real Caddyfile, Garage settings and set-up script", () => {
    expect(stack.services.caddy!.volumes).toContain("./Caddyfile:/etc/caddy/Caddyfile:ro");
    expect(stack.services.garage!.volumes).toContain("./garage.toml:/etc/garage.toml:ro");
    expect(stack.services["garage-init"]!.volumes).toContain("./garage-init.sh:/garage-init.sh:ro");
  });

  it("publishes no port", () => {
    for (const service of Object.values(stack.services)) expect(service.ports).toBeUndefined();
  });

  it("gives Caddy the address of the Caddyfile", () => {
    expect(read("Caddyfile")).toMatch(/^repetitor\.local \{/m);
    const caddy = stack.services.caddy as { networks?: { default?: { aliases?: string[] } } };
    expect(caddy.networks?.default?.aliases).toContain("repetitor.local");
  });
});

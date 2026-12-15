import { describe, expect, it } from "vitest";
import {
  buildApiVars,
  buildProdVars,
  buildTrustedOrigins,
  buildWorkerEnv,
  parseVars,
} from "./vars.ts";

const fresh = {
  deepinfraKey: "",
  newSecret: () => "new-secret",
  newToken: () => "new-token",
};

describe("buildProdVars", () => {
  it("creates the secrets and the address on a first install", () => {
    const vars = parseVars(buildProdVars("", { ...fresh, deepinfraKey: "dev-key" }));
    expect(vars).toEqual({
      BETTER_AUTH_SECRET: "new-secret",
      BETTER_AUTH_URL: "http://repetitor.local:8080",
      WORKER_TOKEN: "new-token",
      DEEPINFRA_API_KEY: "dev-key",
    });
  });

  it("keeps a secret that exists and does not ask for a new one", () => {
    const existing = "BETTER_AUTH_SECRET=old-secret\nWORKER_TOKEN=old-token\n";
    const text = buildProdVars(existing, {
      deepinfraKey: "",
      newSecret: () => {
        throw new Error("the secret must not be generated again");
      },
      newToken: () => {
        throw new Error("the token must not be generated again");
      },
    });
    expect(parseVars(text)).toMatchObject({
      BETTER_AUTH_SECRET: "old-secret",
      WORKER_TOKEN: "old-token",
    });
  });

  it("changes nothing on a second run", () => {
    const first = buildProdVars("", fresh);
    expect(buildProdVars(first, fresh)).toBe(first);
  });

  it("keeps a value the owner changed and lines it does not know", () => {
    const existing = "# mine\nBETTER_AUTH_URL=http://other:1\nTUTOR_MODEL=x\n";
    const vars = parseVars(buildProdVars(existing, fresh));
    expect(vars.BETTER_AUTH_URL).toBe("http://other:1");
    expect(vars.TUTOR_MODEL).toBe("x");
    expect(buildProdVars(existing, fresh)).toContain("# mine\n");
  });

  it("fills an empty key and does not write an empty key from nothing", () => {
    const existing = "DEEPINFRA_API_KEY=\n";
    expect(
      parseVars(buildProdVars(existing, { ...fresh, deepinfraKey: "dev-key" })).DEEPINFRA_API_KEY,
    ).toBe("dev-key");
    expect(buildProdVars("", fresh)).not.toContain("DEEPINFRA_API_KEY");
  });

  it("keeps a value with an equals sign", () => {
    const existing = "BETTER_AUTH_SECRET=abc==\n";
    expect(parseVars(buildProdVars(existing, fresh)).BETTER_AUTH_SECRET).toBe("abc==");
  });
});

describe("buildWorkerEnv", () => {
  const prod = "WORKER_TOKEN=tok\nDEEPINFRA_API_KEY=key\nBETTER_AUTH_SECRET=hidden\n";

  it("points the worker at the production API with the production token", () => {
    const vars = parseVars(buildWorkerEnv("", prod, "http://localhost:8080"));
    expect(vars).toEqual({
      API_URL: "http://localhost:8080",
      WORKER_TOKEN: "tok",
      DEEPINFRA_API_KEY: "key",
    });
  });

  it("replaces the old address and keeps the other lines", () => {
    const existing = "API_URL=http://localhost:8787\nWORKER_TOKEN=old\nVISION_MODEL=m\n";
    const vars = parseVars(buildWorkerEnv(existing, prod, "http://localhost:8080"));
    expect(vars).toMatchObject({
      API_URL: "http://localhost:8080",
      WORKER_TOKEN: "tok",
      VISION_MODEL: "m",
    });
  });

  it("changes nothing on a second run", () => {
    const first = buildWorkerEnv("", prod, "http://localhost:8080");
    expect(buildWorkerEnv(first, prod, "http://localhost:8080")).toBe(first);
  });
});

describe("buildTrustedOrigins", () => {
  it("trusts the name, the current IP and localhost", () => {
    expect(buildTrustedOrigins("192.168.1.20")).toBe(
      "http://repetitor.local:8080,http://192.168.1.20:8080,http://localhost:8080",
    );
  });

  it("leaves out the IP when the Mac has none", () => {
    expect(buildTrustedOrigins("")).toBe("http://repetitor.local:8080,http://localhost:8080");
  });
});

describe("buildApiVars", () => {
  it("adds the origins and drops an old list", () => {
    const prod = "BETTER_AUTH_SECRET=s\nBETTER_AUTH_TRUSTED_ORIGINS=http://10.0.0.1:8080\n";
    const vars = parseVars(buildApiVars(prod, "10.0.0.2"));
    expect(vars.BETTER_AUTH_TRUSTED_ORIGINS).toContain("http://10.0.0.2:8080");
    expect(vars.BETTER_AUTH_TRUSTED_ORIGINS).not.toContain("10.0.0.1");
    expect(vars.BETTER_AUTH_SECRET).toBe("s");
  });
});

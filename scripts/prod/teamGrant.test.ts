import { describe, expect, it } from "vitest";
import { checkEmail, reportAccount, teamGrantSql } from "./teamGrant.ts";

describe("checkEmail", () => {
  it("accepts an email and returns it in lower case", () => {
    expect(checkEmail("  Someone.Name+tag@Example.com ")).toBe("someone.name+tag@example.com");
  });

  it.each([
    "",
    "someone",
    "someone@",
    "@example.com",
    "someone@example",
    "some one@example.com",
    "a'b@example.com",
    "a@b.com'; DROP TABLE user; --",
    "a@b.com; UPDATE user SET role = 'team'",
    'a"b@example.com',
  ])("refuses %j", (value) => {
    expect(() => checkEmail(value)).toThrow("not an email");
  });
});

describe("teamGrantSql", () => {
  it("sets the role of one account and selects it", () => {
    expect(teamGrantSql("Someone@Example.com")).toBe(
      "UPDATE user SET role = 'team' WHERE email = 'someone@example.com'; " +
        "SELECT email, role FROM user WHERE email = 'someone@example.com';",
    );
  });

  it("refuses text that is not an email, so no SQL is made", () => {
    expect(() => teamGrantSql("x@y.com' OR '1'='1")).toThrow("not an email");
  });
});

describe("reportAccount", () => {
  const output = (rows: unknown[]) =>
    JSON.stringify([
      { results: [], success: true },
      { results: rows, success: true },
    ]);

  it("shows the account with its role", () => {
    const text = reportAccount(output([{ email: "a@b.com", role: "team" }]), "a@b.com");
    expect(text).toBe("a@b.com  role: team");
  });

  it("says so when no account has the email", () => {
    expect(() => reportAccount(output([]), "a@b.com")).toThrow("no account with the email a@b.com");
  });

  it("gives back output it cannot read, as it is", () => {
    expect(reportAccount("some table\n", "a@b.com")).toBe("some table");
    expect(reportAccount("{}", "a@b.com")).toBe("{}");
  });
});

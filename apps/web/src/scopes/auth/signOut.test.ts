import { describe, expect, it, vi } from "vitest";
import { endSession } from "./signOut.ts";

const deps = (signOut: () => Promise<{ error?: unknown }>) => {
  const calls: string[] = [];
  return {
    calls,
    deps: {
      signOut: async () => {
        calls.push("signOut");
        return signOut();
      },
      clearPassword: () => void calls.push("clearPassword"),
      reload: () => void calls.push("reload"),
    },
  };
};

describe("endSession", () => {
  it("ends the session, erases the saved password, then reloads the page", async () => {
    const { calls, deps: d } = deps(async () => ({ error: null }));
    expect(await endSession(d)).toBe("ended");
    expect(calls).toEqual(["signOut", "clearPassword", "reload"]);
  });

  it("changes nothing and says 'server' when the server refuses", async () => {
    const { calls, deps: d } = deps(async () => ({ error: { message: "Server error" } }));
    expect(await endSession(d)).toBe("server");
    expect(calls).toEqual(["signOut"]);
  });

  it("changes nothing and says 'network' when the call fails without an answer", async () => {
    const { calls, deps: d } = deps(() => Promise.reject(new Error("Failed to fetch")));
    expect(await endSession(d)).toBe("network");
    expect(calls).toEqual(["signOut"]);
  });

  it("works again after a failure, so «Повторить» can end the session", async () => {
    const signOut = vi
      .fn<() => Promise<{ error?: unknown }>>()
      .mockResolvedValueOnce({ error: {} })
      .mockResolvedValueOnce({ error: null });
    const reload = vi.fn();
    const d = { signOut, clearPassword: vi.fn(), reload };
    expect(await endSession(d)).toBe("server");
    expect(reload).not.toHaveBeenCalled();
    expect(await endSession(d)).toBe("ended");
    expect(reload).toHaveBeenCalledOnce();
  });
});

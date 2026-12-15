import { describe, expect, it } from "vitest";
import { KEEP_BACKUPS, backupNames, backupsToRemove, chooseBackup } from "./backups.ts";

const days = (count: number) =>
  Array.from({ length: count }, (_, i) => `2026-11-${String(i + 1).padStart(2, "0")}`);

describe("backupNames", () => {
  it("lists dated folders newest first and ignores everything else", () => {
    const entries = [
      "2026-12-01",
      "notes",
      "2026-12-03",
      ".tmp-2026-12-04",
      "2026-12-02",
      "2026-12-3",
    ];
    expect(backupNames(entries)).toEqual(["2026-12-03", "2026-12-02", "2026-12-01"]);
  });
});

describe("backupsToRemove", () => {
  it("keeps the 14 newest folders and removes the older ones", () => {
    const entries = days(17);
    expect(KEEP_BACKUPS).toBe(14);
    expect(backupsToRemove(entries)).toEqual(["2026-11-03", "2026-11-02", "2026-11-01"]);
  });

  it("removes nothing when there are 14 folders or fewer", () => {
    expect(backupsToRemove(days(14))).toEqual([]);
    expect(backupsToRemove(days(3))).toEqual([]);
    expect(backupsToRemove([])).toEqual([]);
  });

  it("never removes an entry that is not a dated folder", () => {
    expect(backupsToRemove([...days(15), "state", "readme.txt"])).toEqual(["2026-11-01"]);
  });

  it("keeps the number of folders it is given", () => {
    expect(backupsToRemove(days(5), 2)).toEqual(["2026-11-03", "2026-11-02", "2026-11-01"]);
  });
});

describe("chooseBackup", () => {
  const entries = ["2026-12-01", "2026-12-02", "state"];

  it("returns the folder that is in the copies", () => {
    expect(chooseBackup(entries, "2026-12-01")).toBe("2026-12-01");
  });

  it("refuses a name that is not in the copies", () => {
    expect(() => chooseBackup(entries, "2026-12-09")).toThrow('no copy named "2026-12-09"');
    expect(() => chooseBackup(entries, "")).toThrow("no copy named");
  });

  it("refuses an entry that is not a dated folder and a path out of the copies", () => {
    expect(() => chooseBackup(entries, "state")).toThrow("no copy named");
    expect(() => chooseBackup(entries, "../state")).toThrow("no copy named");
    expect(() => chooseBackup(entries, "2026-12-01/..")).toThrow("no copy named");
  });
});

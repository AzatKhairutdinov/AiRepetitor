import { describe, expect, it } from "vitest";
import { lessonDate, lessonState } from "./lessonStatus.ts";

describe("lessonState", () => {
  it("is «Готовится» until the «Конспект» and the textbook are ready", () => {
    expect(lessonState({ status: "queued" })).toBe("preparing");
    expect(lessonState({ status: "digestReady", textbookStatus: "pending" })).toBe("preparing");
  });

  it("is «Проверьте» for a prepared lesson and for a lesson that stopped", () => {
    expect(lessonState({ status: "digestReady", textbookStatus: "done" })).toBe("check");
    expect(lessonState({ status: "failed" })).toBe("check");
    expect(lessonState({ status: "noLanguage" })).toBe("check");
  });

  it("is «Выдан» once the lesson is given", () => {
    expect(lessonState({ status: "digestReady", givenAt: "2026-12-29T10:00:00Z" })).toBe("given");
  });
});

describe("lessonDate", () => {
  it("is the day and the month", () => {
    expect(lessonDate("2026-12-29T10:00:00Z")).toBe("29.12");
  });
});

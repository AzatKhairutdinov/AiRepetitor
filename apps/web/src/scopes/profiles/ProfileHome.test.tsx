import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter, Outlet, Route, Routes } from "react-router";
import { describe, expect, it } from "vitest";
import type { ProfileContext } from "@/shared/profile.ts";
import { ProfileHome } from "./ProfileHome.tsx";

const draw = (materials: ProfileContext["materials"]) => {
  const context: ProfileContext = {
    profile: { id: "p1", language: "en", name: "Английский", createdAt: "2026-03-01T08:00:00Z" },
    materials,
    openUpload: () => undefined,
    reload: () => undefined,
  };
  return renderToStaticMarkup(
    <MemoryRouter>
      <Routes>
        <Route element={<Outlet context={context} />}>
          <Route path="*" element={<ProfileHome />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
};

describe("ProfileHome", () => {
  it("asks for the first material when there are no lessons", () => {
    const out = draw([]);
    expect(out).toContain("Загрузите первый материал");
    expect(out).toMatch(/<button[^>]*>Загрузить материал<\/button>/);
  });

  it("asks for nothing when there is a lesson to open", () => {
    const lesson = {
      id: "m1",
      profileId: "p1",
      status: "digestReady" as const,
      createdAt: "2026-03-14T09:30:00Z",
    };
    expect(draw([lesson])).not.toContain("Загрузить");
  });
});

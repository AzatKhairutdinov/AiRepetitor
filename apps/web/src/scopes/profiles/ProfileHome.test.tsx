import { getProfilesListProfilesQueryKey } from "@airepetitor/contract/react-query";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter, Outlet, Route, Routes } from "react-router";
import { describe, expect, it } from "vitest";
import type { ProfileContext } from "@/shared/profile.ts";
import { ProfileHome } from "./ProfileHome.tsx";

const PROFILE: ProfileContext["profile"] = {
  id: "p1",
  language: "en",
  name: "Английский",
  createdAt: "2026-03-01T08:00:00Z",
};

const draw = (
  materials: ProfileContext["materials"],
  notebook: Partial<ProfileContext["profile"]> = {},
) => {
  const context: ProfileContext = {
    profile: { ...PROFILE, ...notebook },
    materials,
    openUpload: () => undefined,
    reload: () => undefined,
  };
  const client = new QueryClient();
  const classes = [{ ...PROFILE, classroomId: "c1", className: "A2", tutorName: "Анна" }];
  client.setQueryData(getProfilesListProfilesQueryKey(), {
    status: 200,
    data: { items: [], classes, tutor: false, removalMessageDue: false },
  });
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Routes>
          <Route element={<Outlet context={context} />}>
            <Route path="*" element={<ProfileHome />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
};

describe("ProfileHome", () => {
  it("asks for the first material when there are no lessons", () => {
    const out = draw([]);
    expect(out).toContain("Загрузите первый материал");
    expect(out).toMatch(/<button[^>]*>Загрузить материал<\/button>/);
  });

  it("says in a class notebook that the Tutor's first lesson will appear there", () => {
    const out = draw([], { classroomId: "c1" });
    expect(out).toContain("Вы в классе");
    expect(out).toContain("Урока пока нет. Когда Анна его выдаст, он появится здесь.");
    expect(out).not.toContain("Загрузить");
  });

  it("offers «Загрузить урок» in an empty read-only notebook", () => {
    const out = draw([], { readOnly: true });
    expect(out).toMatch(/<button[^>]*>Загрузить урок<\/button>/);
    expect(out).not.toContain("Загрузить материал");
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

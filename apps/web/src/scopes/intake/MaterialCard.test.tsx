import {
  getMaterialsGetDigestQueryKey,
  getMaterialsGetMaterialQueryKey,
} from "@airepetitor/contract/react-query";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter, Outlet, Route, Routes } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { Pen } from "@/components/kit/pen.tsx";
import type * as SerbianScript from "@/shared/serbian/script.tsx";
import type { Material } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { DIGEST, MATERIAL, MATERIAL_LIST, PROFILE } from "../../screenshot/fixtures.ts";
import { MaterialCard } from "./MaterialCard.tsx";

// The choice of Serbian script lives in the browser, so a static page has none to read.
vi.mock("@/shared/serbian/script.tsx", async (original) => ({
  ...(await original<typeof SerbianScript>()),
  useSerbianScript: () => ["latin", () => undefined],
}));

/** The page of a lesson. `material` and `digest` are the answers to their reads; `null` is none. */
const draw = (
  material: Material | null,
  {
    digest = { status: 200, data: DIGEST } as object | null,
    screen = <MaterialCard />,
    answer = material && ({ status: 200, data: material } as object | null),
  } = {},
) => {
  const id = material?.id ?? MATERIAL.id;
  const client = new QueryClient();
  if (answer) client.setQueryData(getMaterialsGetMaterialQueryKey(id), answer);
  if (digest && material?.status === "digestReady")
    client.setQueryData(getMaterialsGetDigestQueryKey(id), digest);
  const context = { profile: PROFILE, materials: MATERIAL_LIST.items };
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/profiles/${PROFILE.id}/materials/${id}`]}>
        <Routes>
          <Route path="/profiles/:profileId" element={<Outlet context={context} />}>
            <Route path="materials/:materialId" element={screen} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
};

/** The key of the pen of the page: its drawing lasts as long as the key stays. */
const penKey = (material: Material) => {
  let key: string | null = null;
  function Probe() {
    const pen = MaterialCard().props.children as ReactElement;
    if (pen.type === Pen) key = pen.key;
    return null;
  }
  draw(material, { screen: <Probe /> });
  return key;
};

const PEN = 'aria-label="Взять ручку"';
const HINT = "Пока ждёте, можно порисовать.<br/>Ручка справа внизу.";

describe("the pen of a lesson page", () => {
  it.each(["uploading", "processing"] as const)(
    "lies on a lesson that is being prepared (%s), and the sheet says so",
    (status) => {
      const out = draw({ ...MATERIAL, status });
      expect(out).toContain(PEN);
      expect(out).toContain(HINT);
    },
  );

  it.each(["digestReady", "failed", "noLanguage"] as const)(
    "lies on a lesson with the status %s, with no line about the wait",
    (status) => {
      const out = draw({ ...MATERIAL, status });
      expect(out).toContain(PEN);
      expect(out).not.toContain("порисовать");
    },
  );

  it("lies on a lesson with no «Конспект», with no line about the wait", () => {
    const out = draw(MATERIAL, { digest: { status: 404, data: { message: "нет" } } });
    expect(out).toContain("У этого материала нет конспекта");
    expect(out).toContain(PEN);
    expect(out).not.toContain("порисовать");
  });

  it("is not there while the page loads, or when there is no such lesson", () => {
    expect(draw(null)).not.toContain(PEN);
    const missing = { status: 404, data: { message: "нет" } };
    expect(draw(null, { answer: missing })).not.toContain(PEN);
  });

  it("drops the drawing on another lesson, and when the «Конспект» replaces the wait", () => {
    const ready = penKey(MATERIAL);
    expect(ready).not.toBeNull();
    expect(penKey({ ...MATERIAL, id: "m2" })).not.toBe(ready);
    expect(penKey({ ...MATERIAL, status: "processing" })).not.toBe(ready);
  });
});

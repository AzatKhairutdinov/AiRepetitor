import {
  getListLanguagesQueryKey,
  getProfileMaterialsListMaterialsQueryKey,
  getProfilesGetTextbookQueryKey,
  getProfilesListProfilesQueryKey,
  getTeamListFlowsQueryKey,
} from "@airepetitor/contract/react-query";
import { QueryClient, QueryClientProvider, type QueryKey } from "@tanstack/react-query";
import type { ComponentProps, ReactNode } from "react";
import { flushSync } from "react-dom";
import { type Root, createRoot } from "react-dom/client";
import { MemoryRouter, Outlet, Route, Routes } from "react-router";
import { afterEach, beforeEach, expect, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { MaterialSummary, Profile } from "../../../../libs/contract/src/client/api.schemas.ts";
import { ShellRoute } from "../app/ShellRoute.tsx";
import { profileRowClass } from "../shared/profileRow.ts";
import { LANGUAGES, PROFILE, PROFILES } from "./fixtures.ts";

/** What the screen shows in the screenshot: the data of a language, when the screen sits in it. */
interface LanguageData {
  profile: Profile;
  materials: MaterialSummary[];
}

interface Screen {
  /** The address the router starts at. */
  at?: string;
  /** The route pattern of the screen, so it reads its parameters from `at`. */
  route?: string;
  /** Routes inside the screen, for a screen that draws them in its `Outlet`. */
  nested?: ReactNode;
  /** Wraps the screen in a stand-in for the context of ProfileLayout (not for ProfileLayout itself). */
  inProfile?: LanguageData & { reload?: () => void };
  /** Draws the screen under the top menu. On by default for a screen of a language; the Team screens ask for it. */
  inShell?: boolean;
  /** The menu has the links of the Team. On by default; `false` for an account with no Team access. */
  team?: boolean;
  /** Reads what the menu shows of the account (the entry file gives the session's email and «Выйти»). */
  useAccount?: ComponentProps<typeof ShellRoute>["useAccount"];
  /** Fills the cache with what the screen reads. A call to the network fails the test. */
  seed: (put: (key: QueryKey, data: unknown) => void) => void;
}

/** A 200 answer, as the generated query functions return it. */
const answer = (data: unknown) => ({ data, status: 200 as const, headers: new Headers() });

const useAnna = () => ({ email: "anna@example.com" });

let root: Root | undefined;
let host: HTMLElement | undefined;
let network: string[] = [];

/** Moves the pointer to the empty corner, so that no part shows its hover look in a picture. */
export async function parkPointer() {
  const corner = document.body.appendChild(document.createElement("div"));
  // Above the sticky top menu, which would take the pointer from the corner.
  corner.className = "fixed top-0 left-0 z-50 size-px";
  await userEvent.hover(corner);
  corner.remove();
}

beforeEach(async () => {
  // The pointer stays where the last test clicked, also a test of another file.
  await parkPointer();
  network = [];
  // What one test opened must not change what the next one shows.
  localStorage.clear();
  vi.stubGlobal("fetch", (input: RequestInfo | URL) => {
    network.push(String(input));
    return Promise.reject(new Error("The screenshot test seeded nothing for this call"));
  });
});

afterEach(async () => {
  // A phone-width test must not leave its viewport to the next test.
  await page.viewport(DESKTOP_WIDTH, 800);
  root?.unmount();
  host?.remove();
  root = host = undefined;
  vi.unstubAllGlobals();
});

/** Stands in for ProfileLayout: gives its screen the row and the context it would give. */
function ProfileOutlet({
  profile,
  materials,
  reload = () => undefined,
}: NonNullable<Screen["inProfile"]>) {
  const context = { profile, materials, openUpload: () => undefined, reload };
  return (
    <div className={profileRowClass}>
      <Outlet context={context} />
    </div>
  );
}

/** Draws the screen in a router and a query cache that holds only the seeded data. */
export function show(
  ui: ReactNode,
  {
    at = "/",
    route = "*",
    nested,
    inProfile,
    inShell = inProfile !== undefined,
    team = true,
    useAccount = useAnna,
    seed,
  }: Screen,
) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { staleTime: Infinity, retry: false, refetchOnWindowFocus: false },
    },
  });
  const put = (key: QueryKey, data: unknown) => client.setQueryData(key, answer(data));
  // What the menu reads: the Team answer, one language, no lessons and an empty textbook. The screen
  // may seed its own after.
  if (inShell) {
    if (team) put(getTeamListFlowsQueryKey(), { items: [] });
    else client.setQueryData(getTeamListFlowsQueryKey(), { ...answer({}), status: 403 });
    put(getProfilesListProfilesQueryKey(), { ...PROFILES, items: [PROFILE] });
    put(getListLanguagesQueryKey(), LANGUAGES);
    put(getProfileMaterialsListMaterialsQueryKey(PROFILE.id), { items: [] });
    put(getProfilesGetTextbookQueryKey(PROFILE.id), { sections: [] });
  }
  seed(put);

  const screen = (
    <Route path={route} element={ui}>
      {nested}
    </Route>
  );
  const inScreen = inProfile ? (
    <Route element={<ProfileOutlet {...inProfile} />}>{screen}</Route>
  ) : (
    screen
  );
  host = document.body.appendChild(document.createElement("div"));
  host.dataset.testid = "screen";
  root = createRoot(host);
  flushSync(() =>
    root!.render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[at]}>
          <Routes>
            {inShell ? (
              <Route element={<ShellRoute useAccount={useAccount} />}>{inScreen}</Route>
            ) : (
              inScreen
            )}
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  );
}

/** The width of the viewport of a desktop screenshot. */
const DESKTOP_WIDTH = 1280;

const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));

/**
 * Fails when the screen shows no sheet, or a sheet it shows is not as wide as the page. For a screen
 * of a language on a computer.
 */
export function expectFullSheets() {
  const width = (part: Element) => part.getBoundingClientRect().width;
  const sheets = [...document.querySelectorAll('[data-slot="spread"]')].filter((sheet) =>
    sheet.checkVisibility(),
  );
  expect(sheets.length, "the screen shows no sheet").toBeGreaterThan(0);
  const pageWidth = width(document.querySelector('[data-slot="page"]')!);
  for (const sheet of sheets)
    expect(width(sheet), "a sheet is not as wide as the page").toBeCloseTo(pageWidth);
}

/**
 * Compares the screen with its saved image. The image is named after the screen and the colour
 * scheme of the run, because both runs are Chromium on Linux and would share one file name.
 * `target` is the screen by default; a window that opens over the page gives its own.
 * `width` is the width of the viewport in pixels: 1280 by default, 360 for a phone.
 */
export async function matchScreen(
  name: string,
  target = page.getByTestId("screen"),
  width = DESKTOP_WIDTH,
) {
  const dark = matchMedia("(prefers-color-scheme: dark)").matches;
  await frame();
  await document.fonts.ready;
  expect(network, "the screen asked the network for what the test did not seed").toEqual([]);
  // The whole screen must fit in the viewport, or the picture would cut it off.
  await page.viewport(width, Math.max(800, document.documentElement.scrollHeight));
  await expect.element(target).toMatchScreenshot(`${name}-${dark ? "dark" : "light"}`);
}

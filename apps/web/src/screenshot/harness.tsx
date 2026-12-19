import { getTeamListFlowsQueryKey } from "@airepetitor/contract/react-query";
import { QueryClient, QueryClientProvider, type QueryKey } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { flushSync } from "react-dom";
import { type Root, createRoot } from "react-dom/client";
import { MemoryRouter, Outlet, Route, Routes } from "react-router";
import { afterEach, beforeEach, expect, vi } from "vitest";
import { page } from "vitest/browser";
import type { MaterialSummary, Profile } from "../../../../libs/contract/src/client/api.schemas.ts";
import { ShellRoute } from "../app/ShellRoute.tsx";

/** What the screen shows in the screenshot: the Profile menu's data, when the screen sits in it. */
interface ProfileMenu {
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
  /** Wraps the screen in a stand-in for the Profile menu's context (not for ProfileLayout itself). */
  inProfile?: ProfileMenu;
  /** Draws the screen inside the header and the reading container. On by default for a screen in the Profile menu; the Team screens ask for it. */
  inShell?: boolean;
  /** The account control the header shows at its right end (the entry file gives «Выйти»). */
  account?: ReactNode;
  /** Fills the cache with what the screen reads. A call to the network fails the test. */
  seed: (put: (key: QueryKey, data: unknown) => void) => void;
}

/** A 200 answer, as the generated query functions return it. */
const answer = (data: unknown) => ({ data, status: 200 as const, headers: new Headers() });

let root: Root | undefined;
let host: HTMLElement | undefined;
let network: string[] = [];

beforeEach(() => {
  network = [];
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

/** Stands in for the Profile menu: gives its screen the context ProfileLayout would give. */
function ProfileOutlet({ profile, materials }: ProfileMenu) {
  const context = { profile, materials, openUpload: () => undefined, reload: () => undefined };
  return <Outlet context={context} />;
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
    account,
    seed,
  }: Screen,
) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { staleTime: Infinity, retry: false, refetchOnWindowFocus: false },
    },
  });
  // The shell asks whether the account sees the Team menu; the screen may seed its own answer after.
  const put = (key: QueryKey, data: unknown) => client.setQueryData(key, answer(data));
  if (inShell) put(getTeamListFlowsQueryKey(), { items: [] });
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
              <Route element={<ShellRoute account={account} />}>{inScreen}</Route>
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

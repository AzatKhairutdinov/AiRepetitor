import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { WordWindow } from "./wordWindow.tsx";

// The window draws in a portal, which a static render skips, so the test draws its content in place.
vi.mock("@/components/ui/popover.tsx", () => ({
  Popover: ({ children }: { children: ReactNode }) => children,
  PopoverAnchor: () => null,
  PopoverContent: ({ children }: { children: ReactNode }) => children,
}));

const draw = (answer: object) => {
  const request = { entryId: "e1", phrase: "la casa", position: 1 };
  const client = new QueryClient();
  client.setQueryData(["translateWord", "p1", request], answer);
  const tapped = { key: 1, element: {} as HTMLElement, profileId: "p1", request, word: "casa" };
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <WordWindow tapped={tapped} script={(text) => text} onClose={() => undefined} />
    </QueryClientProvider>,
  );
};

describe("WordWindow", () => {
  it("says that a closed lesson gets no new translations, with no «Повторить»", () => {
    const out = draw({ state: "closed", text: "Новые переводы в уроках класса закрыты." });
    expect(out).toContain("Новые переводы в уроках класса закрыты.");
    expect(out).not.toContain("Повторить");
  });
});

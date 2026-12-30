import { isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { SIGN_OUT_REASON } from "./reasons.ts";
import { SignOutButton, SignOutFailed } from "./SignOutButton.tsx";

type Element = ReactElement<Record<string, unknown>>;

// The window draws in a portal, which a static render skips, so the test calls the part and reads the elements it returns.
const elements = (node: ReactNode, found: Element[] = []) => {
  if (Array.isArray(node)) node.forEach((child) => elements(child, found));
  else if (isValidElement<Record<string, unknown>>(node)) {
    found.push(node);
    elements(node.props.children as ReactNode, found);
  }
  return found;
};
const texts = (tree: Element[]) =>
  tree.map((e) => e.props.children).filter((c) => typeof c === "string");

describe("SignOutButton", () => {
  it("shows a «Выйти» button that is not a submit button and has no window open", () => {
    const out = renderToStaticMarkup(<SignOutButton />);
    expect(out).toMatch(/<button[^>]*type="button"[^>]*>Выйти<\/button>/);
    expect(out).not.toMatch(/<button[^>]* disabled[=>\s]/);
    expect(out).not.toContain(SIGN_OUT_REASON.title);
  });

  it("looks like a bordered button by default and like a link when the card asks for it", () => {
    expect(renderToStaticMarkup(<SignOutButton />)).toContain("border-input");
    const link = renderToStaticMarkup(<SignOutButton variant="link" />);
    expect(link).toContain("underline");
    expect(link).not.toContain("border-input");
    expect(link).toMatch(/<button[^>]*type="button"[^>]*>Выйти<\/button>/);
  });

  it("is «Выйти из аккаунта» across the window of the name", () => {
    const out = renderToStaticMarkup(<SignOutButton variant="menu" />);
    expect(out).toContain("w-full");
    expect(out).toMatch(/<button[^>]*type="button"[^>]*>Выйти из аккаунта<\/button>/);
  });
});

describe("SignOutFailed", () => {
  const draw = (props: Partial<Parameters<typeof SignOutFailed>[0]> = {}) =>
    elements(
      SignOutFailed({
        reason: "network",
        retrying: false,
        onRetry: () => undefined,
        onClose: () => undefined,
        ...props,
      }),
    );

  it("says there is no connection when the network failed, with one button, «Повторить»", () => {
    const tree = draw({ reason: "network" });
    expect(texts(tree)).toEqual(
      expect.arrayContaining([SIGN_OUT_REASON.title, SIGN_OUT_REASON.network, "Повторить"]),
    );
    expect(texts(tree)).not.toContain(SIGN_OUT_REASON.server);
    expect(tree.filter((e) => e.props["type"] === "button")).toHaveLength(1);
  });

  it("says the server did not answer when the server returned an error", () => {
    const tree = draw({ reason: "server" });
    expect(texts(tree)).toEqual(
      expect.arrayContaining([SIGN_OUT_REASON.title, SIGN_OUT_REASON.server, "Повторить"]),
    );
    expect(texts(tree)).not.toContain(SIGN_OUT_REASON.network);
  });

  it("keeps the two texts the Student reads", () => {
    expect(SIGN_OUT_REASON.network).toBe(
      "Не удалось выйти: нет связи с сервером. Нажмите «Повторить».",
    );
    expect(SIGN_OUT_REASON.server).toBe(
      "Не удалось выйти: сервер не ответил. Нажмите «Повторить».",
    );
  });

  it("calls the retry when «Повторить» is pressed, and disables it while the retry runs", () => {
    const onRetry = vi.fn();
    const retry = (retrying: boolean) =>
      draw({ onRetry, retrying }).find((e) => e.props.children === "Повторить")!.props;
    (retry(false)["onClick"] as () => void)();
    expect(onRetry).toHaveBeenCalledOnce();
    expect(retry(false)["disabled"]).toBe(false);
    expect(retry(true)["disabled"]).toBe(true);
  });

  it("closes the window, leaving the session as it was, when the Student dismisses it", () => {
    const onClose = vi.fn();
    const dialog = draw({ onClose })[0]!.props as { onOpenChange: (open: boolean) => void };
    dialog.onOpenChange(true);
    expect(onClose).not.toHaveBeenCalled();
    dialog.onOpenChange(false);
    expect(onClose).toHaveBeenCalledOnce();
  });
});

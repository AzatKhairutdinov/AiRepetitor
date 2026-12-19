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
});

describe("SignOutFailed", () => {
  const draw = (props: Partial<Parameters<typeof SignOutFailed>[0]> = {}) =>
    elements(
      SignOutFailed({
        retrying: false,
        onRetry: () => undefined,
        onClose: () => undefined,
        ...props,
      }),
    );

  it("gives the reason in Russian and one button, «Повторить»", () => {
    const tree = draw();
    expect(texts(tree)).toEqual(
      expect.arrayContaining([SIGN_OUT_REASON.title, SIGN_OUT_REASON.text, "Повторить"]),
    );
    expect(tree.filter((e) => e.props["type"] === "button")).toHaveLength(1);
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

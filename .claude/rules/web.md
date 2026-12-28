---
paths: ["apps/web/**"]
---

# Web screens are built from the parts catalog

A screen lives in a scope folder, `apps/web/src/scopes/<scope>`, named after a scope of `architecture/products.c4`. It never goes in `shared/` or `app/` (see `CLAUDE.md`, section Layers).

The web app has a base: tokens in `apps/web/src/styles/tokens.css`, basic parts in `apps/web/src/components/ui` (shadcn, edited by us), own parts in `apps/web/src/components/kit`. `apps/web/src/components/CATALOG.md` lists every part with one line. Read it before you write markup.

## Choose a part in this order

Stop at the first step that gives you what the screen needs.

1. **Catalog.** Use a part as it is.
2. **A variant of an existing part.** Add a `cva` variant to the part (`variant`, `size`, `tone`). Do not copy the part.
3. **A composition.** Build the new thing from existing parts in the screen, or in a new own part when two or more screens need it.
4. **The official shadcn registry.** Look the part up with the shadcn server (`mcp__shadcn__*`) and add it as a basic part. Follow the `web-add-primitive` skill.
5. **A new own part.** Only when steps 1 to 4 give nothing. Put it in `components/kit`, built from `components/ui`.

## Rules

- A screen imports parts from `@/components/ui` and `@/components/kit` only. It writes no `<button>`, `<input>`, `<table>` or heading of its own look.
- Colours, radius and fonts come from the tokens through Tailwind names (`bg-background`, `text-muted-foreground`). No raw colour, no Tailwind palette name, no inline `style`.
- Corners: a sheet, window, drop list, button, field, card and bottom message have 8 px (`rounded-md`, `rounded-panel`). A small thing inside a part, e.g. a list row or a badge, has 4 px (`rounded-sm`). Exceptions: the profile letter, a counter and the close button of a window are circles. Letter cells, tab corners, the edge of a bottom sheet, the marker stroke, the yellow button and the logo keep their own shapes.
- Spacing: a space between blocks, or at the edge of a card, window or sheet, is a multiple of 8 px (`2`, `4`, `6`). A space inside a small part is 4 px (`1`), 12 px (`3`) or a multiple of 8 px. Exceptions: a space that only makes up for the width of a line or of a drawn mark stays as it is, e.g. `ml-6.25`. Paper keeps its own spaces with `print:` classes.
- Add a colour as a token in `tokens.css` with a light and a dark value, then a name in `@theme inline`. Dark follows the choice of the Learner (the button in the top menu), or the device while there is no choice. The `data-theme` mark on the page root (`light` or `dark`) holds the theme, see `apps/web/src/shared/theme.ts`; there is still no `.dark` class.
- `mise run check:fast` fails on a class that is not in the theme, an arbitrary value (`p-[7px]`), a colour code, an inline `style` and a raw `<button>`, `<input>`, `<select>`, `<textarea>`, `<table>` or `<dialog>`. It does not check `components/ui` (raw elements and inline style stay there) and `components/kit` (raw elements stay there, inline style does not). Keep a table of classes in a variable named `...Class` or `...Classes`, so the check reads it. See `docs/adr/0010-web-base-and-style-rules.md`.
- Join classes with `cn` from `@/lib/utils.ts`. Pick a look by a variant, not by a class that overrides the part.
- Every part opens with a one-line JSDoc: it is the catalog line. After you add or change a part, run `mise run generate` and commit `CATALOG.md`.
- A screen reads data through the generated query hooks from `@airepetitor/contract`. Types come from `libs/contract` (see `typespec-first.md`).
- A failure shows the Learner a reason and one action (see `fallbacks.md`).
- A new own part gets a test in `components/kit/kit.test.tsx`. A new dependency needs a person's approval.

Skills: `web-ui` builds a screen, `web-add-primitive` adds a basic part.

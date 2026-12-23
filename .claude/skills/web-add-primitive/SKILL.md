---
name: web-add-primitive
description: Add a basic part from the official shadcn registry to apps/web. Use when the catalog, a variant and a composition give no part for a screen.
---

1. Check `apps/web/src/components/CATALOG.md` first. Add a part only when a variant or a composition cannot give it.
2. Find the part with the shadcn server: search the registry, then read its source and its dependencies.
3. Add it with `pnpm dlx shadcn@4.24.1 add <name>` in `apps/web`. `components.json` sets the folder `src/components/ui` and the token file.
4. Fit the new file to the repository:
   - Start it with a one-line JSDoc that says what the part is for.
   - Import `cn` from `@/lib/utils.ts`, and write the import paths with the `.tsx` or `.ts` ending, as the other parts do.
   - Replace raw colours and Tailwind palette names with the token names. Add a token to `src/styles/tokens.css` with a light and a dark value when none fits.
   - Remove inline `style` and any `.dark` class. Dark follows the `data-theme` mark on the page root.
   - Keep the exports as `export { A, B }` at the end of the file.
5. If the part needs a package that `apps/web/package.json` does not list, stop and ask a person. Add no dependency alone.
6. Run `mise run generate` to update `CATALOG.md`. Unused basic parts are fine: knip treats `components/ui` as entry points.
7. Run `mise run check` and fix everything it reports.

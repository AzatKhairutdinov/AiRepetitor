---
name: web-ui
description: Build or change a web screen in apps/web. Use when the task adds a screen, changes its layout, or needs a new part for a screen.
---

1. Read `apps/web/src/components/CATALOG.md` and `.claude/rules/web.md`.
2. Name each block of the screen: header, list, form, notice, empty state, detail. Match each block to a part. Start from the templates `ListPage` and `DetailPage` when the screen is a list or a detail.
3. If no part fits, go down the order of the rules: a variant of an existing part, then a composition, then the official shadcn registry, then a new own part. Say in the commit message which step you reached and why the steps above it gave nothing.
4. For the shadcn registry, follow the `web-add-primitive` skill. For a new own part, add `apps/web/src/components/kit/<name>.tsx` built from `components/ui`, start it with a one-line JSDoc, and add a test to `kit.test.tsx`.
5. Write the screen with the parts and Tailwind names from the tokens. Load data with the generated query hooks. Show a failure as a reason and one action.
6. Run `mise run generate` when you added or changed a part.
7. Add or update the tests of the screen, then run `mise run check` and fix everything it reports.

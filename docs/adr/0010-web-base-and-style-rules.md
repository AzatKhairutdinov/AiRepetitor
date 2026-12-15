# The web app has one base, and the code check guards it

The web screens are built from parts on a shared base. The code check fails when a screen goes round the base, so the base does not decay. This record states the stack, where the decisions come from, the result of the linter test, the options and the one knip exception.

**Stack:** Tailwind CSS v4 with the colours in one file, `apps/web/src/styles/tokens.css` (light values, dark values under `prefers-color-scheme`, no `.dark` class and no switch). Basic parts from shadcn/ui on Radix in `apps/web/src/components/ui`, edited by us. Own parts built from them in `apps/web/src/components/kit`. `apps/web/src/components/CATALOG.md` lists every part with the first line of its JSDoc and is generated. Screens read data through the query hooks that orval generates from TypeSpec (`@airepetitor/contract/react-query`). Each screen has a screenshot test in a light and a dark scheme (`apps/web/vitest.config.ts`). The rules for the agents that build screens are in `.claude/rules/web.md` and the skills `web-ui` and `web-add-primitive`.

**Source of the decisions:** the Polymath request that moved the web app to this base (request 66390cf7-4f40-49a0-b6cf-78f01c65dd51). The author answered its open questions there: keep today's light colours, dark follows the device, add the browser to the image and CI, add the knip exception, and do this request before "Границы слоёв" and "Карта системы". The agents' own plan files (`WEB_SHADCN_PLAN.md` and its `web.md`) were not readable from this repository; the rules of the request and the shadcn documentation were the source.

## The style rules

In every file of `apps/web/src` outside the basic parts, the own parts and the tests, the fast check (`mise run check:fast`, through `oxlint`) fails on:

1. a class that is not in the theme, such as a Tailwind palette name (`bg-red-500`) or a typo;
2. an arbitrary value in a class (`p-[7px]`, `[color:red]`);
3. a colour code (`#fff`, `rgb(...)`) in a string;
4. an inline `style` prop, on an element or on a part;
5. a raw `<button>`, `<input>`, `<select>`, `<textarea>`, `<table>` or `<dialog>`.

| Folder                        | Raw elements | Classes and colour codes | Inline style  |
| ----------------------------- | ------------ | ------------------------ | ------------- |
| `components/ui` (basic parts) | allowed      | not checked              | allowed       |
| `components/kit` (own parts)  | allowed      | not checked              | **forbidden** |
| the rest, `*.test.*` excepted | forbidden    | checked                  | forbidden     |

Inline style is allowed only in the basic parts, where Radix writes it (the width of the progress bar). Tests are not screens: the token test must read colour codes, and the part tests render raw elements.

A class is read in a `className` or `class` attribute, in a call of `cn`, `clsx`, `cx` or `twMerge`, in a property `className` or `class`, and in a variable whose name ends in `Class` or `Classes` (a table of classes, such as `OWNER_CLASS`). The rule `known-classes` lists `GROUPS` of `study/parts.tsx` too. A table kept under another name is not read.

**The linter test.** Question: can oxlint enforce the five bans? Result: yes, with a small JS plugin of ours, `apps/web/lint/web-style.js` (oxlint 1.95.0, JS plugins). No second linter is needed, and ESLint is not installed.

- Oxlint has no rule that asks Tailwind whether a class exists. The plugin loads `tokens.css` into Tailwind's own design system (`__unstable__loadDesignSystem` of `tailwindcss`) and asks it, so the answer is the one the build gives, and our theme (`--color-*: initial`) makes palette names unknown. The same call tells an arbitrary value from a named one. A `data-[state=open]:` variant is not an arbitrary value; only a value or a property is.
- Oxlint has the rules `react/forbid-elements`, `react/forbid-dom-props` and `react/forbid-component-props`, and they work. They need the `react` plugin, which is off in our config. Turning it on switches on its other rules for all web files, and the screens then show new warnings (`set-state-in-effect`). So the plugin has its own two small rules, `no-raw-elements` and `no-inline-style`, and no existing rule changes.
- `scripts/web-style-lint.test.ts` runs oxlint with the real config over small files for each ban and each folder.

**Arbitrary values that exist today.** The screens that moved to the base keep their exact look, print values included (`print:text-[10.5pt]`, `mb-[0.2rem]`). The rule would fail on 52 of them, and changing screens is out of this task's scope. The option `allowArbitrary` of `known-classes` in `.oxlintrc.json` lists them, by file and by exact class. A new file, or a new arbitrary class in an old file, fails. The list may only shrink: a class leaves it when the screen takes a theme class or a token. Review date of the list: 2027-03-15. A person decides whether to keep the list; this record is that question.

## Considered options

- **ESLint for `apps/web` only**, with `eslint-plugin-better-tailwindcss` or an own rule: the fallback of the plan. It adds a second linter, a second config and a dependency that needs a person, for what oxlint does with one plugin file. Kept as the way out if the oxlint JS plugins change: they are in alpha.
- **Oxlint with its `react` plugin** for elements and style: see above, it brings other rules with it.
- **Banning arbitrary values with no list:** the cleanest rule, but it would force a change of 14 screens and their reference images in a task made to add rules.
- **`grep` in a shell script:** cannot tell a class from a text, and cannot ask Tailwind.
- **Stylelint or a CSS-only check:** the classes and the elements are in TSX, not in CSS.

## The knip exception

`knip.json` lists `apps/web/src/components/ui/**/*.tsx` as entry points of the web workspace. A basic part from the shadcn registry may stay unused until a screen needs it, and knip would report it as an unused file. This is the one exception of the check, and it covers only the basic parts. The own parts in `components/kit` are not covered: a kit part that no screen uses is reported. The rules of knip are otherwise unchanged.

## Consequences

- A screen that goes round the base fails `mise run check:fast`, before CI and before a person reads it.
- The plugin depends on `__unstable__loadDesignSystem` of Tailwind. A Tailwind upgrade runs `scripts/web-style-lint.test.ts`, which fails first if the call changes.
- A new part or a new token needs no change in the rules: the plugin reads the theme each time.

# AGENTS.md — regex101clone

## Stack
- Vite 8, React 19, TypeScript 6 (strict)
- Oxlint for linting; Vitest for tests (node by default, jsdom per file)
- No Tailwind or CSS framework — plain CSS only

## Commands
| Step | Command |
|---|---|
| Dev server | `npm run dev` |
| Typecheck | `tsc -b` |
| Lint | `npx oxlint` |
| Test | `npx vitest run` |
| Build | `npm run build` |

Run in order before committing: **typecheck → lint → test**. `.github/workflows/checks.yml` runs the same steps and a build on every pull request; there, a lint warning fails the check.

## Source layout
- `src/lib/` — pure logic (regex engine, tokenizer)
- `src/components/` — React components
- `src/index.css` — global styles, a single dark palette in `:root` (no light theme or `prefers-color-scheme` switch)

## Gotchas
- Vitest runs in its default **node** environment. There is no `vitest.config.*` and no `test` block in `vite.config.ts`. Component and hook tests opt into jsdom with a per-file `// @vitest-environment jsdom` comment and use `@testing-library/react`.
- Tests live in a `__tests__/` folder next to the code they cover.

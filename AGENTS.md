# context-kit — agent guide

Agent Setup Doctor for Claude Code, Cursor and Codex: scan a repo (GitHub
URL incl. monorepos, or pasted manifest), doctor existing AGENTS.md/CLAUDE.md,
fix-it diff, verified setup generation, score badge/report card, CLI +
GitHub Action + VS Code extension. Live at https://ck.collectiveai.tools,
npm `@raohanish/contextkit`.

Machine-readable version of this file: `.context-kit/manifest.json`.
If the two disagree, the manifest's `verifiedAt` date decides — then fix both.

## Verified commands

Run these exactly; do not guess alternatives. All verified 2026-12-25
(Node >= 22, see `.nvmrc`). `npm run verify:agent` re-checks that every
command and path in the manifest still exists.

```bash
npm ci                  # install (use ci, not install, for reproducible deps)
npm run dev             # dev server, http://localhost:5173
npm run lint            # ESLint over src/
npx tsc --noEmit        # typecheck (strict, noUncheckedIndexedAccess)
npm test                # Vitest, happy-dom
npm run build           # tsc + vite build -> dist/
npm run verify:agent    # manifest commands/paths still exist?
```

Single test file: `npx vitest run src/lib/generator.test.ts`

## Definition of done

A change is done when `npm run lint`, `npx tsc --noEmit`, `npm test` and
`npm run build` all pass, and new behaviour has a test. CI
(`.github/workflows/ci.yml`) runs the same four plus `verify:agent`.

## Repo map

```text
src/App.tsx                  wizard shell (Stack -> Assistant -> Download), URL state, theme
src/components/ToolPicker.tsx       step 1: tool selection, versions, custom rules
src/components/AssistantPicker.tsx  step 2: assistant selection
src/components/Preview.tsx          step 3: generated-file preview + zip download
src/data/tools.ts            24 tool definitions + CATEGORIES + PRESETS (large file, ~2.4k lines)
src/data/assistants.ts       6 assistant generators + shared content builders
src/data/combos.ts           cross-tool rules (e.g. Next.js + Prisma)
src/lib/generator.ts         mergeFiles, generateContextKit (JSZip), downloadZip
src/lib/scan.ts              manifest scan (JS/Python/Go/Rust) + doctor + verified setup
src/lib/proof.ts             before/after agent-readiness proof (deterministic)
src/lib/skills.ts            vetted skills catalog + recommendations
src/lib/fixit.ts             deterministic fix-it edits + line diff
src/lib/github.ts            GitHub URL scan incl. monorepo tree search
src/lib/badge.ts             score badge + report card SVG
src/components/ScanPanel.tsx scan/doctor/fix-it/badge UI
scripts/context-kit.mjs      zero-dep CLI: scan/doctor(--fix/--badge/--package)/generate/check/proof
vscode/                      VS Code extension (thin CLI wrapper)
action.yml                   GitHub Action: drift check in CI
src/lib/generator.test.ts    generator + data smoke tests
src/components/App.test.tsx  UI tests
src/main.tsx                 entry + ErrorBoundary
```

## Boundaries

- Do not edit `package-lock.json` by hand; regenerate via npm.
- Do not commit `dist/`, `coverage/`, or `.env*` (gitignored).
- `.claude/settings.local.json` is a developer's local Claude permissions —
  never rely on it, never widen it.
- Generated output is the product: changing a template string in
  `src/data/assistants.ts` changes every user's zip. Update tests in the
  same change and call it out in the PR description.
- Tool ids are stable identifiers (they appear in shareable URLs,
  `?stack=nextjs,prisma`). Never rename an id; add a new one instead.

## Conventions

- TypeScript strict, no `any`. `noUncheckedIndexedAccess` is on — array
  access can be `undefined`; handle it, don't assert it away without a comment.
- React functional components only (except `ErrorBoundary` in `main.tsx`).
- Tests: Vitest + Testing Library, happy-dom. Prefer `fireEvent` for simple
  interactions; do not mock the DOM.
- Conventional commits: `feat:` / `fix:` / `refactor:` / `test:` / `docs:`.
- Adding a tool or assistant: follow `CONTRIBUTING.md` exactly, then run
  `npm test` — smoke tests validate ids, presets and generators.

## Known gaps (do not "fix" silently in unrelated PRs)

- Manual-pick flow still uses per-assistant formats; scan flow emits
  AGENTS.md + manifest + vetted skills.
- Scanning is manifest-only (no lockfiles/folder structure); Java/PHP/Ruby/
  mobile unsupported; GitHub URL scan is public repos only.
- VS Code extension not yet published to the Marketplace (manual step).

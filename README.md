# context-kit — Agent Setup Doctor

[![CI](https://github.com/hanishrao/context-kit/actions/workflows/ci.yml/badge.svg)](https://github.com/hanishrao/context-kit/actions/workflows/ci.yml)
[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue.svg)](LICENSE)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](CONTRIBUTING.md)
[![Ko-fi](https://img.shields.io/badge/support-Ko--fi-FF5E5B?logo=ko-fi&logoColor=white)](https://ko-fi.com/hanish)
[![Live](https://img.shields.io/badge/try%20it-live-7c3aed)](https://ck.collectiveai.tools)
[![npm](https://img.shields.io/npm/v/@raohanish/contextkit?logo=npm&color=cb3837)](https://www.npmjs.com/package/@raohanish/contextkit)
[![Agent context score: 100/100](context-kit-badge.svg)](https://ck.collectiveai.tools/?repo=hanishrao/context-kit)

<a href="https://collectiveai.tools/tools/6b2bcdeef7902dec147c82d3?utm_source=badge" target="_blank" rel="noopener"><img src="https://collectiveai.tools/api/badge/6b2bcdeef7902dec147c82d3.svg" alt="Featured on Collective AI Tools" width="220" height="56"></a>

> **Your `CLAUDE.md` says Next 14. Your `package.json` says Next 15. Your agent is writing last year's code.**

context-kit scans your real repo, doctors your existing agent context (`AGENTS.md` / `CLAUDE.md` / Cursor rules), shows you the exact fixes as a diff, generates a verified setup, proves the improvement, and keeps it correct in CI. For **Claude Code, Cursor, and Codex**.

**[Try it live →](https://ck.collectiveai.tools)** · **[Scan this repo itself →](https://ck.collectiveai.tools/?repo=hanishrao/context-kit)** — paste any public GitHub repo URL for a one-click scan. Runs in your browser; nothing is uploaded or stored.

```bash
npx @raohanish/contextkit doctor        # score your setup /100
npx @raohanish/contextkit doctor --fix  # preview exact edits (red/green diff)
```

![context-kit doctor catching stale versions and conflicts, fix-it applying edits, score reaching 100/100](docs/assets/context-kit-promo.gif)

## CI: doctor score on every PR

The GitHub Action posts (and updates) one comment per PR with the doctor score and findings, then fails on drift:

```yaml
permissions:
  pull-requests: write
steps:
  - uses: actions/checkout@v4
  - uses: hanishrao/context-kit@main
```

Exact installed versions are read from `package-lock.json` / `pnpm-lock.yaml` / `yarn.lock` when present (CLI and GitHub URL scan).

## Why

Agent context files rot silently. Versions move, scripts get renamed, commands disappear — and your agent confidently follows instructions that stopped being true months ago. context-kit treats your manifest as ground truth and checks every claim in your context against it. Deterministically — no LLM guessing, no fake benchmarks.

## How it works

### 1. Scan — don't pick from a list
Paste a GitHub repo URL for a one-click scan (shareable: `ck.collectiveai.tools/?repo=owner/name`), or paste your manifest manually. Stack is detected with exact versions:

| Ecosystem | Manifest | Detects (examples) |
|---|---|---|
| JavaScript / TypeScript | `package.json` | Next.js, React, Vue, Prisma, Drizzle, Supabase, Vitest, Playwright |
| Python | `pyproject.toml`, `requirements.txt` | FastAPI, Django, Flask, SQLAlchemy, pytest, ruff, mypy (uv / poetry / pip) |
| Go | `go.mod` | Gin, Echo, Fiber, GORM + Go version |
| Rust | `Cargo.toml` | Axum, Actix Web, Tokio, SQLx + edition |
| Java | `pom.xml`, `build.gradle` | Spring Boot, Quarkus, Hibernate, JUnit |
| PHP | `composer.json` | Laravel, Symfony, PHPUnit, Guzzle |
| Ruby | `Gemfile` | Rails, Sinatra, RSpec, Sidekiq |

Monorepos: root + subfolder packages are discovered automatically — web picker chips, CLI per-package scores (`doctor --package apps/web`). The top-level folder map is included in the generated guide.

### 2. Doctor — find what's wrong with your current context
Score out of 100, with findings like:

- **Stale versions** — "Context says Next.js 14, `package.json` has `next@^15.1.0`"
- **Conflicts + token cost** — context telling the agent to use two package managers, duplicated rules, and what your context costs in tokens every session.
- **Stale commands** — context says `npm test`, but the script was renamed to `test:unit` months ago
- Missing or placeholder test command, no lint / typecheck / build command
- Bloated context (>200 lines gets skimmed and burns tokens every session)
- No commands at all, unpinned runtime, possible secrets in the context file

### 3. Fix-it — see the exact edits before anything changes
Doctor doesn't just complain. It shows a red/green diff of the deterministic fixes it would make: stale versions updated, renamed scripts replaced (`npm test` → `npm run test:unit`), leaked secrets redacted, missing verified-commands block added. Ambiguous cases are skipped with a warning — never guessed.

```bash
npx @raohanish/contextkit doctor --fix           # preview diff
npx @raohanish/contextkit doctor --fix --write   # apply to AGENTS.md / CLAUDE.md
```

### 4. Verified setup — commands that actually exist
Download a zip containing:

- **`AGENTS.md`** — lean agent guide: detected stack with exact versions, repo folder map, verified commands, definition of done, boundaries, stack rules
- **`.context-kit/manifest.json`** — machine-readable twin of the above
- **`scripts/verify-agent-context.mjs`** — fails when the manifest drifts from your repo manifest
- **`.github/workflows/context-kit-drift.yml`** — CI drift check, ready to commit
- Assistant config (`CLAUDE.md`, `.cursor/rules/*.mdc`, …), per-tool skills, ADRs, slash commands, `.env.example`

Every command is derived from tools **declared in your manifest** — never invented. No test script in `package.json`? You won't be told to run one.

### 5. Before/after proof — no fake benchmarks
Day-one agent tasks ("run the test command without guessing", "write Next.js 15-era code", "know when a change is done") are checked deterministically against your manifest as ground truth, before vs after, with token cost. It says so plainly in the UI: this is a deterministic check, not an LLM run — and if your existing context is already good, "before" scores high. We don't manufacture a gap.

### 6. Vetted skills shortlist
10 first-party, human-written skills (Code Review, Bug Hunt, Test Writer, Migration Safety, API Security, Performance, Accessibility, Dependency Upgrade, Env & Secrets Audit, Release Notes), ranked by your scanned stack and doctor gaps — no test command? Test Writer jumps to #1, with the reason shown.

Every skill declares its **permissions and token cost**; none bundle scripts, need network, or ask for secrets. Overlapping picks trigger a conflict warning. Installed as modern `.claude/skills/<name>/SKILL.md`, customised with your versions and commands.

### 7. Badge + report card — show your score
Every scan generates a README badge (`agent context | 92/100`) and a 1200×630 report card with your top findings — static SVG from your real score, no backend, no tracking. This repo wears its own: see the badge at the top. Refresh yours anytime with `doctor --badge --write`.

### 8. Stay correct — CLI + GitHub Action

| Command | What it does |
|---|---|
| `npx @raohanish/contextkit scan` | Stack + verified commands |
| `npx @raohanish/contextkit doctor` | Score /100 (exit 1 on critical) |
| `npx @raohanish/contextkit doctor --fix [--write]` | Fix-it diff preview / apply |
| `npx @raohanish/contextkit doctor --badge [--write]` | Score badge SVG for your README |
| `npx @raohanish/contextkit generate --write` | `AGENTS.md` + `.context-kit/manifest.json` |
| `npx @raohanish/contextkit check` | Drift check for CI (exit 1 when stale) |
| `npx @raohanish/contextkit proof` | Before/after agent readiness |
| `npx @raohanish/contextkit doctor --markdown` | PR-comment-ready doctor report |
| `npx @raohanish/contextkit doctor --package apps/web` | One monorepo package |


Zero dependencies, Node ≥ 18, `--dir` / `--json` supported. Or add the Action and context can never silently go stale:

```yaml
# .github/workflows/context-kit-drift.yml
name: Agent context drift
on: [push, pull_request]
jobs:
  drift:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: hanishrao/context-kit@main
```

Upgrade Next 15 → 16 without updating `AGENTS.md` and CI fails with exactly what drifted and how to fix it. Full guide: [docs/cli-and-github-action.md](docs/cli-and-github-action.md).

## VS Code extension
Status-bar doctor score + Command Palette commands (Doctor, Fix-it preview/apply, Badge, Generate) in [`vscode/`](vscode/) — a thin wrapper over the same CLI, no duplicated logic. Marketplace publish pending; build locally with `cd vscode && npm install && npm run compile`.

## Also included: the original generator
No manifest handy, or starting a new project? Pick tools + assistant manually and download config, per-tool skill files, pre-written ADRs, slash commands (`/plan`, `/adr`, `/architecture`, `/code-review`, `/build-fix`), and `.env.example` for Claude Code, Cursor, Windsurf, GitHub Copilot, Gemini CLI, or any LLM.

## Honest limitations
- Scanning reads manifests, lockfiles (exact versions) and the top-level folder map — it does not read your source code. Monorepos supported (root + subfolder packages); private repos use paste flow or CLI.
- Ecosystems: JS/TS, Python, Go, Rust, Java, PHP, Ruby. Mobile (Swift/Kotlin) not yet.
- "Verified" means commands exist in your manifest — context-kit never executes them in your repo. That's deliberate: no surprises.
- Fix-it applies only edits it can prove correct; anything ambiguous is skipped and reported, never guessed.

## Development

This repo dogfoods itself: [`AGENTS.md`](AGENTS.md) + [`.context-kit/manifest.json`](.context-kit/manifest.json) are the agent setup for working on context-kit, and `npm run verify:agent` checks they haven't drifted.

```bash
git clone https://github.com/hanishrao/context-kit
cd context-kit
npm ci
npm run dev          # http://localhost:5173
npm run lint
npx tsc --noEmit
npm test
npm run build
npm run verify:agent
npm run doctor       # context-kit doctor on itself
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for how to add tools, assistants, and cross-tool combos.

## License

[AGPL-3.0-only](LICENSE)

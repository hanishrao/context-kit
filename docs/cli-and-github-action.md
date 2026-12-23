# context-kit CLI + GitHub Action

Keep your agent context correct automatically. Zero dependencies, Node ≥ 18.

## CLI

```bash
npx @raohanish/contextkit scan      # detect stack + verified commands
npx @raohanish/contextkit doctor    # score /100 + findings (exit 1 on critical)
npx @raohanish/contextkit generate --write   # write AGENTS.md + .context-kit/manifest.json
npx @raohanish/contextkit check     # drift check (exit 1 when context is stale) — for CI
npx @raohanish/contextkit proof     # before/after agent-readiness, deterministic

# Or install globally: npm install -g @raohanish/contextkit
# From a clone, the same CLI is: node scripts/context-kit.mjs <command>

# Options: --dir <path>  --json
```

Works with `package.json`, `pyproject.toml`, `requirements.txt`, `go.mod`,
and `Cargo.toml`. Commands are derived only from tools declared in your
manifest — never invented.

## GitHub Action (drift check)

Add `.github/workflows/context-kit-drift.yml` to your repo:

```yaml
name: Agent context drift
on: [push, pull_request]
jobs:
  drift:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: hanishrao/context-kit@main
        # with:
        #   dir: '.'   # if your manifest is not at the repo root
```

When someone upgrades Next.js 15 → 16 (or Prisma, FastAPI, Go…) without
updating `AGENTS.md`, CI fails with exactly what drifted and the fix:

```
✗ Agent context has drifted:
  - next changed: context says ^15.1.0, package.json has ^16.0.0
Fix: context-kit generate --write, then commit AGENTS.md + .context-kit/manifest.json
```

## Typical flow

1. `context-kit generate --write` once; commit `AGENTS.md` + `.context-kit/manifest.json`.
2. Add the workflow above.
3. Context can never silently go stale again.

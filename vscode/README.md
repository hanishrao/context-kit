# context-kit — Agent Setup Doctor (VS Code)

Your `CLAUDE.md` says Next 14. Your `package.json` says Next 15. Your agent is writing last year's code.

This extension doctors your agent context (`AGENTS.md` / `CLAUDE.md`) against your real manifest — stale versions, renamed scripts, missing commands, bloat, leaked secrets — and shows a score in the status bar.

Commands (Command Palette):
- **context-kit: Doctor** — score /100 with findings (monorepo-aware)
- **context-kit: Fix-it diff preview / apply** — deterministic edits only, never guessed
- **context-kit: Write score badge** — `context-kit-badge.svg` for your README
- **context-kit: Generate verified AGENTS.md**

Every command runs the published zero-dependency CLI (`npx @raohanish/contextkit`) in your workspace — same doctor as [ck.collectiveai.tools](https://ck.collectiveai.tools), no duplicated logic. Requires Node ≥ 18.

## Publish (maintainer)
```bash
cd vscode && npm install && npm run compile && npx @vscode/vsce package
# then upload the .vsix at marketplace.visualstudio.com/manage (publisher: hanishrao)
```

import type { Tool } from '../data/tools'
import { TOOLS } from '../data/tools'
import type { OutputFile } from '../data/assistants'

/**
 * Phase 1 — scan + verified setup + doctor.
 *
 * "Verified" here means source-verified: every command we emit exists in the
 * user's own package.json scripts. We never invent a command. (Executing the
 * commands is Phase 2's before/after proof.)
 */

export type Ecosystem = 'javascript' | 'python' | 'go' | 'rust' | 'java' | 'php' | 'ruby'

export interface DetectedTool {
  toolId: string
  /** Display name when there is no context-kit tool pack (e.g. Django, Gin) */
  name?: string
  /** Exact version range from package.json, e.g. "^15.1.0" */
  range: string
  /** Major version, e.g. "15" — matches Tool.versions entries */
  major: string
  /** Dependency name that matched, e.g. "next" */
  via: string
  /** Exact installed version from a lockfile, when available */
  exact?: string
}

export interface ScanResult {
  projectName: string
  ecosystem: Ecosystem
  manifestFile: string
  packageManager: string
  nodeEngine: string | null
  /** Runtime pin label+value, e.g. "Python >=3.12" / "Go 1.22" / "Rust edition 2021" */
  runtime: string | null
  /** Pre-derived verified commands for non-JS ecosystems */
  commands?: { label: string; command: string; script: string }[]
  scripts: Record<string, string>
  dependencies: Record<string, string>
  detected: DetectedTool[]
  /** Dependencies we recognise as notable but have no tool pack for yet */
  unmapped: string[]
  /** Top-level folder map (CLI + GitHub scan), e.g. ['src/', 'src/components/'] */
  structure?: string[]
}

export interface DoctorFinding {
  severity: 'critical' | 'warning' | 'info'
  title: string
  detail: string
  fix: string
  /** Healthy-size token report: shown, but does not lower the score. */
  scoreExempt?: boolean
}

/** dependency name -> context-kit tool id */
const DEP_TO_TOOL: Record<string, string> = {
  next: 'nextjs',
  react: 'react',
  vue: 'vue',
  nuxt: 'vue',
  tailwindcss: 'tailwind',
  express: 'express',
  '@nestjs/core': 'express',
  mongodb: 'mongodb',
  mongoose: 'mongodb',
  pg: 'postgresql',
  postgres: 'postgresql',
  '@supabase/supabase-js': 'supabase',
  openai: 'openai',
  '@anthropic-ai/sdk': 'anthropic',
  vitest: 'vitest',
  jest: 'vitest',
  '@playwright/test': 'playwright',
  playwright: 'playwright',
  '@prisma/client': 'prisma',
  prisma: 'prisma',
  zod: 'zod',
  'drizzle-orm': 'drizzle',
  'next-auth': 'authjs',
  '@auth/core': 'authjs',
  zustand: 'zustand',
  redis: 'redis',
  ioredis: 'redis',
  '@trpc/server': 'trpc',
  wrangler: 'cloudflare-workers',
  vercel: 'vercel',
}

/** Notable deps worth surfacing even without a tool pack. */
const NOTABLE_UNMAPPED = [
  'typescript', 'vite', 'webpack', 'eslint', 'prettier', 'turbo',
  '@tanstack/react-query', 'axios', 'stripe', 'firebase', 'graphql',
  '@apollo/client', 'socket.io', 'bullmq', 'puppeteer', 'cypress',
  'storybook', '@storybook/react', 'three', 'electron', 'react-native',
  'expo', 'svelte', '@angular/core', 'hono', 'fastify', 'typeorm',
  'sequelize', 'knex', 'mysql2', 'better-sqlite3', 'langchain', 'ai',
]

function majorOf(range: string): string {
  const m = range.match(/(\d+)/)
  return m?.[1] ?? ''
}

export function parsePackageJson(text: string): ScanResult {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new Error('That is not valid JSON. Paste the full contents of package.json.')
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error('package.json must be a JSON object.')
  }
  const pkg = raw as Record<string, unknown>

  const strMap = (v: unknown): Record<string, string> => {
    if (typeof v !== 'object' || v === null) return {}
    const out: Record<string, string> = {}
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      if (typeof val === 'string') out[k] = val
    }
    return out
  }

  const dependencies = {
    ...strMap(pkg.dependencies),
    ...strMap(pkg.devDependencies),
  }
  const scripts = strMap(pkg.scripts)

  const pmField = typeof pkg.packageManager === 'string' ? pkg.packageManager : ''
  const packageManager = pmField.split('@')[0] || 'npm'

  const engines = pkg.engines as Record<string, unknown> | undefined
  const nodeEngine = typeof engines?.node === 'string' ? engines.node : null

  const detectedByTool = new Map<string, DetectedTool>()
  const unmapped: string[] = []
  for (const [dep, range] of Object.entries(dependencies)) {
    const toolId = DEP_TO_TOOL[dep]
    if (toolId) {
      if (!detectedByTool.has(toolId)) {
        detectedByTool.set(toolId, { toolId, range, major: majorOf(range), via: dep })
      }
    } else if (NOTABLE_UNMAPPED.includes(dep)) {
      unmapped.push(dep)
    }
  }
  // Express implies a Node backend even if `express` was the only signal.
  if (detectedByTool.has('express') && !detectedByTool.has('nodejs')) {
    detectedByTool.set('nodejs', { toolId: 'nodejs', range: nodeEngine ?? '', major: majorOf(nodeEngine ?? ''), via: 'express' })
  }

  return {
    projectName: typeof pkg.name === 'string' && pkg.name ? pkg.name : 'my-project',
    ecosystem: 'javascript',
    manifestFile: 'package.json',
    packageManager,
    nodeEngine,
    runtime: nodeEngine ? `Node ${nodeEngine}` : null,
    scripts,
    dependencies,
    detected: [...detectedByTool.values()],
    unmapped,
  }
}

/** Commands we can honestly recommend: only scripts that exist. */
export function verifiedCommands(scan: ScanResult): { label: string; command: string; script: string }[] {
  if (scan.commands) return scan.commands
  const pm = scan.packageManager
  const run = (s: string) => (pm === 'npm' ? `npm run ${s}` : `${pm} ${s}`)
  const wanted: [string, string[]][] = [
    ['install', []],
    ['dev', ['dev', 'start:dev', 'develop']],
    ['build', ['build']],
    ['test', ['test', 'test:run', 'test:unit']],
    ['lint', ['lint']],
    ['typecheck', ['typecheck', 'type-check', 'check-types', 'tsc']],
    ['format', ['format', 'format:check']],
  ]
  const out: { label: string; command: string; script: string }[] = []
  for (const [label, candidates] of wanted) {
    if (label === 'install') {
      out.push({ label, command: pm === 'npm' ? 'npm ci' : `${pm} install`, script: '' })
      continue
    }
    const found = candidates.find(c => c in scan.scripts)
    if (found) out.push({ label, command: run(found), script: found })
  }
  return out
}

const PLACEHOLDER_TEST = /no test specified|echo ["']?error/i

/** Exact installed versions from package-lock.json / pnpm-lock.yaml / yarn.lock. */
export function parseLockfile(text: string, file: string): Record<string, string> {
  const exact: Record<string, string> = {}
  try {
    if (file === 'package-lock.json') {
      const lock = JSON.parse(text) as { packages?: Record<string, { version?: string }>; dependencies?: Record<string, { version?: string }> }
      for (const [path, info] of Object.entries(lock.packages ?? {})) {
        const m = path.match(/node_modules\/(.+)$/)
        if (m?.[1] && info.version && !exact[m[1]]) exact[m[1]] = info.version
      }
      for (const [name, info] of Object.entries(lock.dependencies ?? {})) {
        if (info.version && !exact[name]) exact[name] = info.version
      }
    } else if (file === 'pnpm-lock.yaml') {
      for (const m of text.matchAll(/^\s{2}(@?[\w./-]+)@(\d+\.\d+\.\d+[^:\s]*):/gm)) {
        if (m[1] && m[2] && !exact[m[1]]) exact[m[1]] = m[2]
      }
    } else if (file === 'yarn.lock') {
      for (const block of text.split(/\n\n/)) {
        const name = block.match(/^"?(@?[\w./-]+)@/)?.[1]
        const version = block.match(/^\s+version[: ]+"?([\d][^"\s]*)/m)?.[1]
        if (name && version && !exact[name]) exact[name] = version
      }
    }
  } catch { /* unreadable lockfile: keep ranges */ }
  return exact
}

/** Enrich detected tools with exact lockfile versions (major follows exact). */
export function applyLockfile(scan: ScanResult, text: string, file: string): ScanResult {
  const exact = parseLockfile(text, file)
  return {
    ...scan,
    detected: scan.detected.map(d => {
      const version = exact[d.via]
      return version ? { ...d, exact: version, major: version.match(/(\d+)/)?.[1] ?? d.major } : d
    }),
  }
}

export function runDoctor(scan: ScanResult, existingContext = ''): DoctorFinding[] {
  const findings: DoctorFinding[] = []
  const commandLabels = new Set(verifiedCommands(scan).map(c => c.label))
  const has = (...names: string[]) =>
    scan.ecosystem === 'javascript'
      ? names.some(n => n in scan.scripts)
      : names.some(n => commandLabels.has(n))

  if (!has('test', 'test:run', 'test:unit')) {
    findings.push({
      severity: 'critical',
      title: 'No test command',
      detail: `${scan.manifestFile} declares no test command, so an agent cannot verify its own changes.`,
      fix: scan.ecosystem === 'python' ? 'Add pytest and a test suite before trusting agent edits.' : 'Add a test runner and a test command before trusting agent edits.',
    })
  } else if (PLACEHOLDER_TEST.test(scan.scripts.test ?? '')) {
    findings.push({
      severity: 'critical',
      title: 'Test script is a placeholder',
      detail: `"test" runs: ${scan.scripts.test}`,
      fix: 'Replace it with a real test runner — agents will report "tests pass" against this.',
    })
  }
  if (!has('lint')) {
    findings.push({
      severity: 'warning',
      title: 'No lint command',
      detail: 'No lint command detected — style/correctness issues from agents will slip through.',
      fix: scan.ecosystem === 'python' ? 'Add ruff (lint + format) to your dev dependencies.' : scan.ecosystem === 'rust' ? 'Run cargo clippy in CI.' : 'Add a linter and a lint command.',
    })
  }
  if ('typescript' in scan.dependencies && !has('typecheck', 'type-check', 'check-types', 'tsc')) {
    findings.push({
      severity: 'warning',
      title: 'TypeScript without a typecheck command',
      detail: 'typescript is installed but no script runs tsc, so type errors hide until build.',
      fix: 'Add "typecheck": "tsc --noEmit".',
    })
  }
  if (scan.ecosystem !== 'python' && !has('build')) {
    findings.push({
      severity: 'warning',
      title: 'No build command',
      detail: 'No "build" script — an agent cannot confirm the app compiles.',
      fix: 'Add a "build" script.',
    })
  }
  if (!scan.runtime) {
    findings.push({
      severity: 'info',
      title: 'Runtime version not pinned',
      detail: `No runtime version declared in ${scan.manifestFile}; agents and CI may run different versions.`,
      fix: 'Pin the runtime version in your manifest (engines / requires-python / go directive / rust-version).',
    })
  }
  if (scan.detected.length === 0) {
    findings.push({
      severity: 'info',
      title: 'No known stack detected',
      detail: 'None of the dependencies match a context-kit tool pack yet.',
      fix: 'Pick tools manually below — or tell us which stack to add.',
    })
  }
  if (scan.unmapped.length > 0) {
    findings.push({
      severity: 'info',
      title: `Notable deps without a tool pack: ${scan.unmapped.join(', ')}`,
      detail: 'These are in your stack but context-kit has no curated rules for them yet.',
      fix: 'They are listed in the manifest so agents know they exist; rules are on you for now.',
    })
  }

  const ctx = existingContext.trim()
  if (ctx) {
    const lines = ctx.split('\n').length
    if (lines > 200 || ctx.length > 8000) {
      findings.push({
        severity: 'warning',
        title: 'Existing context file is bloated',
        detail: `${lines} lines / ${ctx.length} chars. Long context files get skimmed, contradict themselves, and burn tokens every session.`,
        fix: 'Cut to under ~150 lines: commands, boundaries, and only rules the model would not guess.',
      })
    }
    // Token cost: context is re-sent every session. ~4 chars/token.
    const tokens = Math.ceil(ctx.length / 4)
    findings.push({
      severity: tokens > 3000 ? 'warning' : 'info',
      title: `Context costs ~${tokens.toLocaleString('en-US')} tokens per session`,
      detail: `${lines} lines / ${ctx.length} chars, re-sent on every agent session before any real work.${tokens > 3000 ? ' That is a lot of budget spent on instructions.' : ''}`,
      fix: tokens > 3000 ? 'Cut rules the model would guess anyway; keep commands, boundaries, and surprises.' : 'Healthy size. Keep it that way — every rule should earn its tokens.',
      scoreExempt: tokens <= 3000,
    })
    // Conflicting package managers: context says use two different ones.
    if (scan.ecosystem === 'javascript') {
      const pms = ['npm', 'pnpm', 'yarn', 'bun'].filter(pm =>
        new RegExp(`\\b${pm}\\s+(install|ci|add|run|test)\\b`).test(ctx) ||
        new RegExp(`use ${pm}\\b`, 'i').test(ctx))
      if (pms.length > 1) {
        findings.push({
          severity: 'warning',
          title: `Conflicting package managers in context: ${pms.join(' + ')}`,
          detail: `Context tells the agent to use ${pms.join(' and ')}. Mixed managers corrupt lockfiles and waste turns.${scan.packageManager ? ` package.json says ${scan.packageManager}.` : ''}`,
          fix: scan.packageManager ? `Keep only ${scan.packageManager} commands; delete the rest.` : 'Pick one manager and delete the other commands.',
        })
      }
    }
    // Duplicate rules: same substantial line repeated.
    const seenLines = new Map<string, number>()
    for (const raw of ctx.split('\n')) {
      const line = raw.trim().replace(/^[-*#>]\s*/, '').toLowerCase()
      if (line.length >= 30) seenLines.set(line, (seenLines.get(line) ?? 0) + 1)
    }
    const dupes = [...seenLines.entries()].filter(([, n]) => n > 1)
    if (dupes.length > 0) {
      findings.push({
        severity: 'info',
        title: `${dupes.length} duplicated rule${dupes.length > 1 ? 's' : ''} in context`,
        detail: `Repeated lines waste tokens and can drift apart when edited: "${(dupes[0]?.[0] ?? '').slice(0, 80)}…"`,
        fix: 'Keep one copy of each rule.',
      })
    }
    if (!/npm|pnpm|yarn|bun|make|cargo|pytest|go test|ruff|mypy/.test(ctx)) {
      findings.push({
        severity: 'warning',
        title: 'Existing context has no commands',
        detail: 'No run/test/build commands mentioned — the single most useful thing for an agent.',
        fix: 'Add the verified commands from this scan.',
      })
    }
    // Stale script mentions: context tells the agent to run a script that
    // no longer exists in package.json (renamed/removed scripts bite more
    // often than stale versions). Built-in package-manager verbs ignored.
    if (scan.ecosystem === 'javascript') {
      const BUILTIN = new Set(['install','ci','add','remove','update','audit','init','exec','dlx','create','publish','link','outdated','why','info','view','pack','version','help','run','test','start','restart','stop'])
      const mentioned = new Set<string>()
      for (const m of ctx.matchAll(/\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?([A-Za-z0-9][\w:./-]*)/g)) {
        const name = (m[1] ?? '').replace(/[.,;)\)\]]+$/, '')
        if (!BUILTIN.has(name)) mentioned.add(name)
      }
      // npm test / npm start shorthand map to scripts of the same name
      for (const m of ctx.matchAll(/\bnpm\s+(test|start)\b/g)) if (m[1]) mentioned.add(m[1])
      for (const name of mentioned) {
        if (!(name in scan.scripts)) {
          findings.push({
            severity: 'critical',
            title: `Stale command in existing context: ${name}`,
            detail: `Context tells the agent to run "${name}", but package.json has no "${name}" script (renamed or removed?). The agent will fail or improvise.`,
            fix: `Update the context to a script that exists (${Object.keys(scan.scripts).slice(0, 6).join(', ')}${Object.keys(scan.scripts).length > 6 ? ', …' : ''}), or regenerate it here.`,
          })
        }
      }
    }
    // Stale version mentions: "Next.js 14" / "next v14" vs detected major.
    for (const d of scan.detected) {
      const toolName = TOOLS.find(t => t.id === d.toolId)?.name ?? d.name
      if (!toolName || !d.major) continue
      const re = new RegExp(`${toolName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*v?(\\d+)`, 'i')
      const m = ctx.match(re)
      if (m?.[1] && m[1] !== d.major) {
        findings.push({
          severity: 'critical',
          title: `Stale ${toolName} version in existing context`,
          detail: `Context says ${toolName} ${m[1]}, ${scan.manifestFile} has ${d.via}@${d.range}. Agents will write ${m[1]}-era code.`,
          fix: `Update the context to ${toolName} ${d.major}, or regenerate it here.`,
        })
      }
    }
    if (/(api[_-]?key|secret|password|token)\s*[:=]\s*['"][^'"]{8,}['"]/i.test(ctx)) {
      findings.push({
        severity: 'critical',
        title: 'Possible secret in context file',
        detail: 'The pasted context appears to contain a credential. Context files get committed and shared.',
        fix: 'Remove it, rotate the credential, and reference env var names only.',
      })
    }
  }

  return findings
}

export function doctorScore(findings: DoctorFinding[]): number {
  let score = 100
  for (const f of findings) {
    if (!f.scoreExempt) score -= f.severity === 'critical' ? 25 : f.severity === 'warning' ? 10 : 3
  }
  return Math.max(0, score)
}

function stackLines(scan: ScanResult, tools: Tool[]): string {
  const byId = new Map(scan.detected.map(d => [d.toolId, d]))
  const lines = tools.map(t => {
    const d = byId.get(t.id)
    return d?.range
      ? `- **${t.name} ${d.major}** (\`${d.via}@${d.range}\`) — ${t.description}`
      : `- **${t.name}** — ${t.description}`
  })
  for (const d of scan.detected) {
    if (!tools.some(t => t.id === d.toolId)) {
      lines.push(`- **${d.name ?? d.toolId} ${d.exact ?? d.major}** (\`${d.via}@${d.range}\`${d.exact ? `, installed ${d.exact}` : ''})`)
    }
  }
  if (scan.unmapped.length > 0) {
    lines.push(`- Also present (no curated rules yet): ${scan.unmapped.map(u => `\`${u}@${scan.dependencies[u] ?? ''}\``).join(', ')}`)
  }
  return lines.join('\n')
}

/** AGENTS.md + manifest + verify script, built only from scanned facts. */
export function generateAgentSetup(scan: ScanResult, tools: Tool[], projectName: string): OutputFile[] {
  const commands = verifiedCommands(scan)
  const today = new Date().toISOString().split('T')[0]
  const doneLabels = commands.filter(c => ['lint', 'typecheck', 'test', 'build'].includes(c.label))

  const agentsMd = `# ${projectName} — agent guide

Generated by context-kit on ${today} from this repo's \`${scan.manifestFile}\`.
Every command below is derived from \`${scan.manifestFile}\` — if one stops
existing, \`node scripts/verify-agent-context.mjs\` will fail. Fix this
file and \`.context-kit/manifest.json\` together.

## Stack (detected, with versions)

${stackLines(scan, tools)}
${scan.runtime ? `- Runtime: ${scan.runtime}\n` : ''}- Package manager: ${scan.packageManager}

${scan.structure && scan.structure.length > 0 ? `## Repo map (folders)\n\n\`\`\`text\n${scan.structure.join('\n')}\n\`\`\`\n\n` : ''}## Verified commands

Run these exactly; do not guess alternatives.

\`\`\`bash
${commands.map(c => c.command.padEnd(28) + `# ${c.label}`).join('\n')}
\`\`\`

## Definition of done

A change is done when ${doneLabels.length > 0 ? doneLabels.map(c => `\`${c.command}\``).join(', ') + ' all pass' : 'the commands above pass'}, and new behaviour has a test.

## Boundaries

- Do not edit lockfiles by hand; regenerate via ${scan.packageManager}.
- Do not commit \`dist/\`, \`coverage/\`, or \`.env*\` — reference env var names only, never values.
- Do not add a dependency without saying why; prefer what is already installed.
- Match existing patterns in neighbouring files before inventing new ones.

## Stack rules

${tools.map(t => `### ${t.name}\n${t.bestPractices.slice(0, 5).map(r => `- ${r}`).join('\n')}`).join('\n\n')}
`

  const manifest = {
    $schema: 'https://ck.collectiveai.tools/schemas/manifest-v1.json',
    project: projectName,
    generatedBy: 'context-kit',
    generatedAt: today,
    source: `${scan.manifestFile} scan`,
    ecosystem: scan.ecosystem,
    manifestFile: scan.manifestFile,
    runtime: scan.runtime,
    packageManager: scan.packageManager,
    nodeEngine: scan.nodeEngine,
    stack: scan.detected.map(d => ({ tool: d.toolId, via: d.via, range: d.range, major: d.major })),
    unmappedDependencies: scan.unmapped,
    commands: Object.fromEntries(commands.map(c => [c.label, c.command])),
    definitionOfDone: doneLabels.map(c => c.command),
    doNotEdit: ['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lockb', 'dist/', 'coverage/', '.env*'],
    verify: 'node scripts/verify-agent-context.mjs',
  }

  const verifyScript = scan.ecosystem !== 'javascript' ? `// Fails when .context-kit/manifest.json drifts from ${scan.manifestFile}.
// Run: node scripts/verify-agent-context.mjs  (add it to CI)
import { readFileSync } from 'node:fs'

const manifest = JSON.parse(readFileSync('.context-kit/manifest.json', 'utf8'))
const source = readFileSync(manifest.manifestFile, 'utf8')
let failed = false
for (const entry of manifest.stack ?? []) {
  if (!source.includes(entry.via)) {
    console.error('✗ stack entry ' + entry.tool + ' (' + entry.via + ') no longer in ' + manifest.manifestFile)
    failed = true
  }
}
if (failed) process.exit(1)
console.log('✓ agent context manifest matches ' + manifest.manifestFile)
` : `// Fails when .context-kit/manifest.json drifts from package.json.
// Run: node scripts/verify-agent-context.mjs  (add it to CI)
import { readFileSync } from 'node:fs'

const manifest = JSON.parse(readFileSync('.context-kit/manifest.json', 'utf8'))
const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
const scripts = pkg.scripts ?? {}
const deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) }
let failed = false

for (const [label, command] of Object.entries(manifest.commands ?? {})) {
  const m = command.match(/(?:npm run|pnpm|yarn|bun run)\\s+(\\S+)/)
  if (m && !(m[1] in scripts)) {
    console.error(\`✗ command "\${label}" runs script "\${m[1]}" which no longer exists in package.json\`)
    failed = true
  }
}
for (const entry of manifest.stack ?? []) {
  if (!(entry.via in deps)) {
    console.error(\`✗ stack entry \${entry.tool} (\${entry.via}) is no longer a dependency\`)
    failed = true
  } else if (deps[entry.via] !== entry.range) {
    console.error(\`✗ \${entry.via} changed: manifest \${entry.range}, package.json \${deps[entry.via]} — regenerate context\`)
    failed = true
  }
}
if (failed) process.exit(1)
console.log('✓ agent context manifest matches package.json')
`

  const driftWorkflow = `# Fails CI when AGENTS.md / .context-kit/manifest.json drift from ${scan.manifestFile}.
# Fix: regenerate at https://ck.collectiveai.tools (or context-kit generate --write) and commit.
name: Agent context drift
on: [push, pull_request]
jobs:
  drift:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: hanishrao/context-kit@main
`

  return [
    { path: 'AGENTS.md', content: agentsMd },
    { path: '.context-kit/manifest.json', content: JSON.stringify(manifest, null, 2) + '\n' },
    { path: 'scripts/verify-agent-context.mjs', content: verifyScript },
    { path: '.github/workflows/context-kit-drift.yml', content: driftWorkflow },
  ]
}

// ─── Python / Go / Rust ──────────────────────────────────────────────────────
// Same contract as package.json scanning: commands are derived only from
// tools actually declared in the manifest (pytest present -> `pytest`;
// standard toolchain commands for Go/Rust). No invented entrypoints.

const PY_TO_TOOL: Record<string, [string, string]> = {
  fastapi: ['fastapi', 'FastAPI'],
  django: ['django', 'Django'],
  flask: ['flask', 'Flask'],
  sqlalchemy: ['sqlalchemy', 'SQLAlchemy'],
  pytest: ['pytest', 'pytest'],
  ruff: ['ruff', 'Ruff'],
  mypy: ['mypy', 'mypy'],
  pydantic: ['pydantic', 'Pydantic'],
  celery: ['celery', 'Celery'],
  redis: ['redis', 'Redis'],
  psycopg: ['postgresql', 'PostgreSQL'],
  'psycopg2-binary': ['postgresql', 'PostgreSQL'],
  openai: ['openai', 'OpenAI'],
  anthropic: ['anthropic', 'Anthropic'],
  uvicorn: ['uvicorn', 'Uvicorn'],
  pymongo: ['mongodb', 'MongoDB'],
}

function detectFrom(
  dependencies: Record<string, string>,
  map: Record<string, [string, string]>,
): DetectedTool[] {
  const byTool = new Map<string, DetectedTool>()
  for (const [dep, range] of Object.entries(dependencies)) {
    const hit = map[dep.toLowerCase()]
    if (hit && !byTool.has(hit[0])) {
      byTool.set(hit[0], { toolId: hit[0], name: hit[1], range, major: majorOf(range), via: dep })
    }
  }
  return [...byTool.values()]
}

export function parsePythonManifest(text: string): ScanResult {
  const isRequirements = !text.includes('[project]') && !text.includes('[tool.')
  const dependencies: Record<string, string> = {}

  if (isRequirements) {
    for (const line of text.split('\n')) {
      const m = line.trim().match(/^([A-Za-z0-9_.-]+)\s*(?:\[[^\]]*\])?\s*([<>=!~].*)?$/)
      if (m?.[1] && !line.trim().startsWith('#') && !line.trim().startsWith('-')) {
        dependencies[m[1].toLowerCase()] = (m[2] ?? '').trim()
      }
    }
  } else {
    // pyproject.toml: dependency strings like "fastapi>=0.110" anywhere,
    // plus poetry-style `fastapi = "^0.110"` lines.
    for (const m of text.matchAll(/"([A-Za-z0-9_.-]+)(?:\[[^\]]*\])?\s*([<>=!~][^"]*)?"/g)) {
      if (m[1]) dependencies[m[1].toLowerCase()] = (m[2] ?? '').trim()
    }
    for (const m of text.matchAll(/^([A-Za-z0-9_-]+)\s*=\s*"([<>=!~^][^"]*)"/gm)) {
      if (m[1] && m[1] !== 'name' && m[1] !== 'version') {
        dependencies[m[1].toLowerCase()] = m[2] ?? ''
      }
    }
    delete dependencies.python
  }

  const nameMatch = text.match(/\[project\][\s\S]*?^name\s*=\s*"([^"]+)"/m)
    ?? text.match(/\[tool\.poetry\][\s\S]*?^name\s*=\s*"([^"]+)"/m)
  const requiresPython = text.match(/requires-python\s*=\s*"([^"]+)"/)?.[1]
    ?? text.match(/^python\s*=\s*"([^"]+)"/m)?.[1]
  const packageManager = text.includes('[tool.uv]') || text.includes('uv.lock')
    ? 'uv'
    : text.includes('[tool.poetry]') ? 'poetry' : 'pip'

  const has = (d: string) => d in dependencies
  const commands: ScanResult['commands'] = [
    {
      label: 'install',
      command: packageManager === 'uv' ? 'uv sync'
        : packageManager === 'poetry' ? 'poetry install'
        : isRequirements ? 'pip install -r requirements.txt' : 'pip install -e .',
      script: '',
    },
  ]
  if (has('pytest')) commands.push({ label: 'test', command: 'pytest', script: 'pytest' })
  if (has('ruff')) {
    commands.push({ label: 'lint', command: 'ruff check .', script: 'ruff' })
    commands.push({ label: 'format', command: 'ruff format --check .', script: 'ruff' })
  }
  if (has('mypy')) commands.push({ label: 'typecheck', command: 'mypy .', script: 'mypy' })

  return {
    projectName: nameMatch?.[1] ?? 'my-project',
    ecosystem: 'python',
    manifestFile: isRequirements ? 'requirements.txt' : 'pyproject.toml',
    packageManager,
    nodeEngine: null,
    runtime: requiresPython ? `Python ${requiresPython}` : null,
    commands,
    scripts: {},
    dependencies,
    detected: detectFrom(dependencies, PY_TO_TOOL),
    unmapped: [],
  }
}

const GO_TO_TOOL: Record<string, [string, string]> = {
  'github.com/gin-gonic/gin': ['gin', 'Gin'],
  'github.com/labstack/echo': ['echo', 'Echo'],
  'github.com/gofiber/fiber': ['fiber', 'Fiber'],
  'gorm.io/gorm': ['gorm', 'GORM'],
  'github.com/jackc/pgx': ['postgresql', 'PostgreSQL'],
  'github.com/redis/go-redis': ['redis', 'Redis'],
  'github.com/sashabaranov/go-openai': ['openai', 'OpenAI'],
}

export function parseGoMod(text: string): ScanResult {
  const moduleName = text.match(/^module\s+(\S+)/m)?.[1] ?? 'my-project'
  const goVersion = text.match(/^go\s+(\d+\.\d+)/m)?.[1]
  const dependencies: Record<string, string> = {}
  for (const m of text.matchAll(/^\s*([\w.-]+\.[\w./-]+)\s+(v[\w.-]+)/gm)) {
    if (m[1] && m[2]) dependencies[m[1]] = m[2]
  }
  const detected = detectFrom(dependencies, GO_TO_TOOL)
  detected.unshift({
    toolId: 'go', name: 'Go', range: goVersion ? `go ${goVersion}` : '',
    major: goVersion?.split('.')[0] ?? '', via: 'go.mod',
  })
  return {
    projectName: moduleName.split('/').pop() ?? moduleName,
    ecosystem: 'go',
    manifestFile: 'go.mod',
    packageManager: 'go modules',
    nodeEngine: null,
    runtime: goVersion ? `Go ${goVersion}` : null,
    commands: [
      { label: 'install', command: 'go mod download', script: '' },
      { label: 'build', command: 'go build ./...', script: 'build' },
      { label: 'test', command: 'go test ./...', script: 'test' },
      { label: 'lint', command: 'go vet ./...', script: 'vet' },
      { label: 'format', command: 'gofmt -l .', script: 'gofmt' },
    ],
    scripts: {},
    dependencies,
    detected,
    unmapped: [],
  }
}

const RUST_TO_TOOL: Record<string, [string, string]> = {
  axum: ['axum', 'Axum'],
  'actix-web': ['actix-web', 'Actix Web'],
  rocket: ['rocket', 'Rocket'],
  tokio: ['tokio', 'Tokio'],
  serde: ['serde', 'Serde'],
  sqlx: ['sqlx', 'SQLx'],
  diesel: ['diesel', 'Diesel'],
  clap: ['clap', 'Clap'],
  redis: ['redis', 'Redis'],
  mongodb: ['mongodb', 'MongoDB'],
}

export function parseCargoToml(text: string): ScanResult {
  const name = text.match(/\[package\][\s\S]*?^name\s*=\s*"([^"]+)"/m)?.[1] ?? 'my-project'
  const edition = text.match(/^edition\s*=\s*"(\d+)"/m)?.[1]
  const rustVersion = text.match(/^rust-version\s*=\s*"([^"]+)"/m)?.[1]
  const dependencies: Record<string, string> = {}
  const depsSection = text.match(/\[dependencies\]([\s\S]*?)(?:\n\[|$)/)?.[1] ?? ''
  const devSection = text.match(/\[dev-dependencies\]([\s\S]*?)(?:\n\[|$)/)?.[1] ?? ''
  for (const section of [depsSection, devSection]) {
    for (const m of section.matchAll(/^([A-Za-z0-9_-]+)\s*=\s*(?:"([^"]+)"|\{[^}]*version\s*=\s*"([^"]+)")/gm)) {
      if (m[1]) dependencies[m[1].toLowerCase()] = m[2] ?? m[3] ?? ''
    }
  }
  const detected = detectFrom(dependencies, RUST_TO_TOOL)
  detected.unshift({
    toolId: 'rust', name: 'Rust', range: edition ? `edition ${edition}` : '',
    major: '', via: 'Cargo.toml',
  })
  return {
    projectName: name,
    ecosystem: 'rust',
    manifestFile: 'Cargo.toml',
    packageManager: 'cargo',
    nodeEngine: null,
    runtime: rustVersion ? `Rust >=${rustVersion}` : edition ? `Rust edition ${edition}` : null,
    commands: [
      { label: 'install', command: 'cargo fetch', script: '' },
      { label: 'build', command: 'cargo build', script: 'build' },
      { label: 'test', command: 'cargo test', script: 'test' },
      { label: 'lint', command: 'cargo clippy -- -D warnings', script: 'clippy' },
      { label: 'format', command: 'cargo fmt --check', script: 'fmt' },
    ],
    scripts: {},
    dependencies,
    detected,
    unmapped: [],
  }
}


const JAVA_TO_TOOL: Record<string, [string, string]> = {
  'spring-boot-starter-web': ['spring-boot', 'Spring Boot'],
  'spring-boot-starter': ['spring-boot', 'Spring Boot'],
  'quarkus-resteasy': ['quarkus', 'Quarkus'],
  'micronaut-http-server-netty': ['micronaut', 'Micronaut'],
  'hibernate-core': ['hibernate', 'Hibernate'],
  'junit-jupiter': ['junit', 'JUnit'],
  'postgresql': ['postgresql', 'PostgreSQL'],
  'mysql-connector-j': ['mysql', 'MySQL'],
}
const PHP_TO_TOOL: Record<string, [string, string]> = {
  'laravel/framework': ['laravel', 'Laravel'],
  'symfony/framework-bundle': ['symfony', 'Symfony'],
  'wordpress': ['wordpress', 'WordPress'],
  'phpunit/phpunit': ['phpunit', 'PHPUnit'],
  'guzzlehttp/guzzle': ['guzzle', 'Guzzle'],
}
const RUBY_TO_TOOL: Record<string, [string, string]> = {
  rails: ['rails', 'Rails'],
  sinatra: ['sinatra', 'Sinatra'],
  rspec: ['rspec', 'RSpec'],
  'rspec-rails': ['rspec', 'RSpec'],
  pg: ['postgresql', 'PostgreSQL'],
  redis: ['redis', 'Redis'],
  sidekiq: ['sidekiq', 'Sidekiq'],
}

export function parseJavaManifest(text: string): ScanResult {
  const isGradle = !text.trim().startsWith('<')
  const dependencies: Record<string, string> = {}
  if (isGradle) {
    for (const m of text.matchAll(/['"]([\w.-]+):([\w.-]+):([\w.+\-]+)['"]/g)) {
      if (m[2]) dependencies[m[2]] = m[3] ?? ''
    }
  } else {
    for (const m of text.matchAll(/<dependency>[\s\S]*?<artifactId>([^<]+)<\/artifactId>[\s\S]*?(?:<version>([^<]+)<\/version>)?[\s\S]*?<\/dependency>/g)) {
      if (m[1]) dependencies[m[1].trim()] = (m[2] ?? '').trim()
    }
  }
  const javaVersion = text.match(/<java\.version>([^<]+)</)?.[1]
    ?? text.match(/<maven\.compiler\.(?:source|release)>([^<]+)</)?.[1]
    ?? text.match(/(?:sourceCompatibility|languageVersion)[^\d]*(\d+)/)?.[1]
  const name = text.match(/<artifactId>([^<]+)<\/artifactId>/)?.[1]?.trim()
    ?? text.match(/rootProject\.name\s*=\s*['"]([^'"]+)['"]/)?.[1] ?? 'my-project'
  const detected = detectFrom(dependencies, JAVA_TO_TOOL)
  detected.unshift({ toolId: 'java', name: 'Java', range: javaVersion ?? '', major: javaVersion?.match(/(\d+)/)?.[1] ?? '', via: isGradle ? 'build.gradle' : 'pom.xml' })
  const pm = isGradle ? 'gradle' : 'maven'
  return {
    projectName: name, ecosystem: 'java', manifestFile: isGradle ? 'build.gradle' : 'pom.xml',
    packageManager: pm, nodeEngine: null, runtime: javaVersion ? `Java ${javaVersion}` : null,
    commands: isGradle ? [
      { label: 'install', command: './gradlew dependencies', script: '' },
      { label: 'build', command: './gradlew build', script: 'build' },
      { label: 'test', command: './gradlew test', script: 'test' },
    ] : [
      { label: 'install', command: 'mvn dependency:resolve', script: '' },
      { label: 'build', command: 'mvn package -DskipTests', script: 'build' },
      { label: 'test', command: 'mvn test', script: 'test' },
    ],
    scripts: {}, dependencies, detected, unmapped: [],
  }
}

export function parseComposerJson(text: string): ScanResult {
  let parsed: { name?: string; require?: Record<string, string>; 'require-dev'?: Record<string, string>; scripts?: Record<string, string | string[]> }
  try { parsed = JSON.parse(text) as typeof parsed } catch { throw new Error('composer.json is not valid JSON.') }
  const dependencies = { ...(parsed.require ?? {}), ...(parsed['require-dev'] ?? {}) }
  const phpVersion = dependencies.php
  delete dependencies.php
  const scripts: Record<string, string> = {}
  for (const [k, v] of Object.entries(parsed.scripts ?? {})) scripts[k] = Array.isArray(v) ? v.join(' && ') : v
  const commands: ScanResult['commands'] = [{ label: 'install', command: 'composer install', script: '' }]
  if ('phpunit/phpunit' in dependencies) commands.push({ label: 'test', command: 'vendor/bin/phpunit', script: 'test' })
  else if (scripts.test) commands.push({ label: 'test', command: 'composer test', script: 'test' })
  if ('laravel/framework' in dependencies) commands.push({ label: 'dev', command: 'php artisan serve', script: 'dev' })
  const detected = detectFrom(dependencies, PHP_TO_TOOL)
  detected.unshift({ toolId: 'php', name: 'PHP', range: phpVersion ?? '', major: phpVersion?.match(/(\d+)/)?.[1] ?? '', via: 'composer.json' })
  return {
    projectName: parsed.name?.split('/').pop() ?? 'my-project', ecosystem: 'php', manifestFile: 'composer.json',
    packageManager: 'composer', nodeEngine: null, runtime: phpVersion ? `PHP ${phpVersion}` : null,
    commands, scripts, dependencies, detected, unmapped: [],
  }
}

export function parseGemfile(text: string): ScanResult {
  const dependencies: Record<string, string> = {}
  for (const m of text.matchAll(/^\s*gem\s+['"]([\w-]+)['"](?:\s*,\s*['"]([^'"]+)['"])?/gm)) {
    if (m[1]) dependencies[m[1]] = m[2] ?? ''
  }
  const rubyVersion = text.match(/^ruby\s+['"]([^'"]+)['"]/m)?.[1]
  const commands: ScanResult['commands'] = [{ label: 'install', command: 'bundle install', script: '' }]
  if ('rspec' in dependencies || 'rspec-rails' in dependencies) commands.push({ label: 'test', command: 'bundle exec rspec', script: 'test' })
  else if ('rails' in dependencies) commands.push({ label: 'test', command: 'bin/rails test', script: 'test' })
  if ('rubocop' in dependencies) commands.push({ label: 'lint', command: 'bundle exec rubocop', script: 'lint' })
  if ('rails' in dependencies) commands.push({ label: 'dev', command: 'bin/rails server', script: 'dev' })
  const detected = detectFrom(dependencies, RUBY_TO_TOOL)
  detected.unshift({ toolId: 'ruby', name: 'Ruby', range: rubyVersion ?? '', major: rubyVersion?.match(/(\d+)/)?.[1] ?? '', via: 'Gemfile' })
  return {
    projectName: 'my-project', ecosystem: 'ruby', manifestFile: 'Gemfile',
    packageManager: 'bundler', nodeEngine: null, runtime: rubyVersion ? `Ruby ${rubyVersion}` : null,
    commands, scripts: {}, dependencies, detected, unmapped: [],
  }
}

/** Auto-detect the manifest type from pasted text and parse it. */
export function parseManifest(text: string): ScanResult {
  const trimmed = text.trim()
  if (!trimmed) throw new Error('Paste a manifest first: package.json, composer.json, pyproject.toml, requirements.txt, go.mod, Cargo.toml, pom.xml, build.gradle, or Gemfile.')
  if (trimmed.startsWith('{')) {
    try {
      const obj = JSON.parse(trimmed) as { require?: Record<string, string> }
      if (obj.require && ('php' in obj.require || Object.keys(obj.require).some(k => k.includes('/')))) return parseComposerJson(trimmed)
    } catch { /* fall through to package.json error */ }
    return parsePackageJson(trimmed)
  }
  if (trimmed.startsWith('<') && trimmed.includes('<project')) return parseJavaManifest(trimmed)
  if (/^\s*gem\s+['"]/m.test(trimmed) || trimmed.includes("source 'https://rubygems.org'") || trimmed.includes('source "https://rubygems.org"')) return parseGemfile(trimmed)
  if (/dependencies\s*\{/.test(trimmed) && /['"][\w.-]+:[\w.-]+:/.test(trimmed)) return parseJavaManifest(trimmed)
  if (/^module\s+\S+/m.test(trimmed) && /^go\s+\d/m.test(trimmed)) return parseGoMod(trimmed)
  if (trimmed.includes('[package]') && trimmed.includes('[dependencies]')) return parseCargoToml(trimmed)
  if (trimmed.includes('[project]') || trimmed.includes('[tool.') || /^[A-Za-z0-9_.-]+\s*[<>=!~]/m.test(trimmed)) {
    return parsePythonManifest(trimmed)
  }
  throw new Error('Could not recognise that manifest. Supported: package.json, composer.json, pyproject.toml, requirements.txt, go.mod, Cargo.toml, pom.xml, build.gradle, Gemfile.')
}

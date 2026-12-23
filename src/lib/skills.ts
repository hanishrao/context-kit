import type { OutputFile } from '../data/assistants'
import { TOOLS } from '../data/tools'
import type { DoctorFinding, ScanResult } from './scan'
import { verifiedCommands } from './scan'

/**
 * Vetted skills shortlist.
 *
 * Honest scope: these are first-party, human-written skills shipped with
 * context-kit — NOT crawled marketplace skills. Every skill declares its
 * permissions up front; none bundle scripts, none need network, none ask
 * for secrets. That is the vetting bar a future marketplace skill must
 * also pass before it can be shortlisted here.
 */

export type SkillPermission = 'read-code' | 'write-code' | 'run-commands'

export interface VettedSkill {
  id: string
  name: string
  description: string
  /** When the agent should reach for this skill */
  trigger: string
  /** Tool ids this skill is tailored for; empty = any stack */
  appliesTo: string[]
  permissions: SkillPermission[]
  /** Estimated tokens when loaded */
  tokenEstimate: number
  conflictsWith: string[]
  /** Doctor finding titles that make this skill urgent */
  doctorBoost: string[]
  body: string
}

export const VETTED_SKILLS: VettedSkill[] = [
  {
    id: 'code-review',
    name: 'Code Review',
    description: 'Review a diff for correctness, security, and stack-specific traps before it merges.',
    trigger: 'Use when reviewing a diff, PR, or staged changes.',
    appliesTo: [],
    permissions: ['read-code', 'run-commands'],
    tokenEstimate: 420,
    conflictsWith: ['bug-hunt'],
    doctorBoost: [],
    body: `Review the diff in this order, reporting [CRITICAL] / [WARNING] / [SUGGESTION]:
1. Correctness: logic errors, edge cases, error paths.
2. Security: injection, auth bypass, missing input validation, secrets in code.
3. Stack traps for {{stack}}: check the stack rules in AGENTS.md one by one.
4. Tests: are new code paths covered? Run {{testCommand}} if available.
5. Simplicity: flag over-engineering and duplicated logic.
Do not rewrite code during review; report findings with file:line.`,
  },
  {
    id: 'bug-hunt',
    name: 'Bug Hunt',
    description: 'Systematic debugging: reproduce, isolate, fix the root cause, add a regression test.',
    trigger: 'Use when fixing a bug, failing test, or unexpected behaviour.',
    appliesTo: [],
    permissions: ['read-code', 'write-code', 'run-commands'],
    tokenEstimate: 380,
    conflictsWith: ['code-review'],
    doctorBoost: [],
    body: `Debug in this order — never guess-fix:
1. Reproduce with the smallest failing case or test.
2. Isolate: bisect inputs, check recent changes, read the actual error.
3. State the root cause in one sentence before changing code.
4. Fix the root cause, not the symptom. No suppressions, no any-casts.
5. Add a regression test, then run {{testCommand}} and {{lintCommand}}.`,
  },
  {
    id: 'test-writer',
    name: 'Test Writer',
    description: 'Write focused tests for new or untested code, matching the existing test style.',
    trigger: 'Use when adding tests or when code has no coverage.',
    appliesTo: ['vitest', 'playwright', 'pytest', 'go', 'rust'],
    permissions: ['read-code', 'write-code', 'run-commands'],
    tokenEstimate: 400,
    conflictsWith: [],
    doctorBoost: ['No test command', 'Test script is a placeholder'],
    body: `Write tests that would fail if the behaviour broke:
1. Mirror the existing test file style, naming, and helpers — do not invent a new harness.
2. Cover: happy path, edge cases, error paths. One behaviour per test.
3. Mock at boundaries (network, DB, time), never mock the unit under test.
4. Run {{testCommand}} and show the result. A test you did not run does not count.`,
  },
  {
    id: 'migration-safety',
    name: 'Migration Safety',
    description: 'Safe schema changes: expand-contract, backfills, rollback plan, no destructive surprises.',
    trigger: 'Use for any database schema change or migration.',
    appliesTo: ['prisma', 'drizzle', 'postgresql', 'mongodb', 'supabase', 'sqlalchemy', 'django', 'gorm', 'sqlx', 'diesel'],
    permissions: ['read-code', 'write-code', 'run-commands'],
    tokenEstimate: 460,
    conflictsWith: [],
    doctorBoost: [],
    body: `For every schema change on {{stack}}:
1. Expand-contract: add new columns/tables first, migrate data, switch code, drop old last. Never rename/drop in the same deploy as the code change.
2. State the rollback plan before running anything.
3. Backfills must be batched and idempotent; estimate row counts first.
4. Check indexes for new query patterns; flag N+1 risks.
5. Never run a migration against production without explicit human approval.`,
  },
  {
    id: 'api-security',
    name: 'API Security',
    description: 'Auth, input validation, rate limits, and data exposure checks for API routes.',
    trigger: 'Use when adding or changing API routes, server actions, or webhooks.',
    appliesTo: ['nextjs', 'express', 'supabase', 'authjs', 'trpc', 'fastapi', 'django', 'flask', 'gin', 'echo', 'fiber', 'axum', 'actix-web', 'rocket'],
    permissions: ['read-code', 'write-code'],
    tokenEstimate: 440,
    conflictsWith: [],
    doctorBoost: [],
    body: `For every endpoint on {{stack}}:
1. Authentication checked server-side on every route — never trust client state.
2. Authorisation: verify the user owns the resource being accessed (IDOR check).
3. Validate all input with a schema (e.g. Zod) at the boundary; reject, do not coerce silently.
4. No secrets, tokens, or internal errors in responses. Reference env var names only.
5. Rate-limit auth and expensive endpoints; verify webhook signatures.`,
  },
  {
    id: 'performance',
    name: 'Performance',
    description: 'Find real bottlenecks with measurements before optimising anything.',
    trigger: 'Use when something is slow or before optimising.',
    appliesTo: ['react', 'nextjs', 'vue', 'postgresql', 'redis'],
    permissions: ['read-code', 'run-commands'],
    tokenEstimate: 360,
    conflictsWith: [],
    doctorBoost: [],
    body: `Measure first, optimise second:
1. Reproduce the slowness and record a number (time, query count, bundle size).
2. Check the usual suspects for {{stack}}: N+1 queries, missing indexes, unmemoised re-renders, oversized bundles, waterfall requests.
3. Change one thing, re-measure, report before/after numbers.
4. No micro-optimisations without a measurement showing they matter.`,
  },
  {
    id: 'accessibility',
    name: 'Accessibility',
    description: 'Keyboard, labels, focus, and contrast checks for UI changes.',
    trigger: 'Use when building or changing UI components.',
    appliesTo: ['react', 'nextjs', 'vue', 'tailwind'],
    permissions: ['read-code', 'write-code'],
    tokenEstimate: 340,
    conflictsWith: [],
    doctorBoost: [],
    body: `For every UI change:
1. Interactive elements are real buttons/links, reachable and operable by keyboard.
2. Every input has a label; every icon-only button has an aria-label.
3. Focus is visible and moves sensibly when dialogs/menus open and close.
4. Text contrast ≥ 4.5:1; never convey meaning by colour alone.
5. Respect prefers-reduced-motion for animations.`,
  },
  {
    id: 'dependency-upgrade',
    name: 'Dependency Upgrade',
    description: 'Upgrade packages safely: changelogs, breaking changes, one at a time, tests green.',
    trigger: 'Use when upgrading dependencies or fixing audit findings.',
    appliesTo: [],
    permissions: ['read-code', 'write-code', 'run-commands'],
    tokenEstimate: 390,
    conflictsWith: [],
    doctorBoost: [],
    body: `Upgrade safely with {{packageManager}}:
1. One major upgrade at a time; read its changelog/migration guide first.
2. Note breaking changes that touch this codebase before installing.
3. Run {{testCommand}}, {{lintCommand}}, and {{buildCommand}} after each upgrade.
4. Never hand-edit the lockfile. If tests fail, report — do not force with overrides silently.`,
  },
  {
    id: 'env-secrets-audit',
    name: 'Env & Secrets Audit',
    description: 'Check env var usage, .env.example completeness, and secret leakage.',
    trigger: 'Use when adding env vars, config, or before a release.',
    appliesTo: [],
    permissions: ['read-code'],
    tokenEstimate: 320,
    conflictsWith: [],
    doctorBoost: ['Possible secret in context file'],
    body: `Audit configuration without ever printing secret values:
1. Every env var read in code is documented in .env.example (name + purpose, no real values).
2. No secret is committed, logged, or exposed to the client bundle.
3. Server-only vars never use public prefixes (NEXT_PUBLIC_, VITE_).
4. Missing required vars fail fast at startup with a clear message.`,
  },
  {
    id: 'release-notes',
    name: 'Release Notes',
    description: 'Turn merged changes into honest, user-facing release notes.',
    trigger: 'Use when preparing a release or changelog entry.',
    appliesTo: [],
    permissions: ['read-code'],
    tokenEstimate: 300,
    conflictsWith: [],
    doctorBoost: [],
    body: `Write release notes from the actual diff/commits:
1. Group by user impact: New, Improved, Fixed. Skip internal refactors unless users feel them.
2. One plain sentence per change; no marketing adjectives, no invented features.
3. Call out breaking changes and required actions first.`,
  },
]

export interface SkillRecommendation {
  skill: VettedSkill
  score: number
  why: string[]
}

export function recommendSkills(scan: ScanResult, findings: DoctorFinding[], limit = 5): SkillRecommendation[] {
  const detected = new Set(scan.detected.map(d => d.toolId))
  const findingTitles = new Set(findings.map(f => f.title))

  const scored = VETTED_SKILLS.map(skill => {
    const why: string[] = []
    let score = 0
    const matched = skill.appliesTo.filter(id => detected.has(id))
    if (skill.appliesTo.length === 0) {
      score += 2
      why.push('useful for any codebase')
    } else if (matched.length > 0) {
      score += 3 + matched.length
      why.push(`matches your ${matched.map(id => TOOLS.find(t => t.id === id)?.name ?? scan.detected.find(d => d.toolId === id)?.name ?? id).join(', ')}`)
    }
    for (const title of skill.doctorBoost) {
      if (findingTitles.has(title)) {
        score += 6
        why.push(`doctor flagged: ${title.toLowerCase()}`)
      }
    }
    return { skill, score, why }
  }).filter(r => r.score > 0)

  scored.sort((a, b) => b.score - a.score || a.skill.tokenEstimate - b.skill.tokenEstimate)
  return scored.slice(0, limit)
}

export function skillConflicts(selectedIds: string[]): [string, string][] {
  const selected = new Set(selectedIds)
  const pairs: [string, string][] = []
  for (const skill of VETTED_SKILLS) {
    if (!selected.has(skill.id)) continue
    for (const other of skill.conflictsWith) {
      if (selected.has(other) && skill.id < other) pairs.push([skill.id, other])
    }
  }
  return pairs
}

function fillTemplate(body: string, scan: ScanResult): string {
  const commands = verifiedCommands(scan)
  const cmd = (label: string, fallback: string) =>
    commands.find(c => c.label === label)?.command ?? fallback
  const stack = scan.detected
    .map(d => {
      const tool = TOOLS.find(t => t.id === d.toolId)
      return `${tool?.name ?? d.name ?? d.toolId} ${d.major}`.trim()
    })
    .join(', ') || 'this stack'
  return body
    .replace(/\{\{stack\}\}/g, stack)
    .replace(/\{\{packageManager\}\}/g, scan.packageManager)
    .replace(/\{\{testCommand\}\}/g, cmd('test', 'the test command'))
    .replace(/\{\{lintCommand\}\}/g, cmd('lint', 'the lint command'))
    .replace(/\{\{buildCommand\}\}/g, cmd('build', 'the build command'))
}

/** Modern skill layout: .claude/skills/<name>/SKILL.md with frontmatter. */
export function generateSkillFiles(scan: ScanResult, selectedIds: string[]): OutputFile[] {
  return VETTED_SKILLS.filter(s => selectedIds.includes(s.id)).map(skill => ({
    path: `.claude/skills/${skill.id}/SKILL.md`,
    content: `---
name: ${skill.id}
description: ${skill.description} ${skill.trigger}
---

# ${skill.name}

<!-- Vetted by context-kit: first-party skill, permissions: ${skill.permissions.join(', ')}; no bundled scripts, no network, no secrets. Customised for ${scan.projectName} from its package.json. -->

${fillTemplate(skill.body, scan)}
`,
  }))
}

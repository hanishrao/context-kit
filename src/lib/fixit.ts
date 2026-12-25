import type { ScanResult } from './scan'
import { verifiedCommands } from './scan'
import { TOOLS } from '../data/tools'

/**
 * Fix-it: deterministic, reviewable edits to an existing context file.
 * Only unambiguous fixes are applied — stale version numbers, stale script
 * mentions with exactly one plausible replacement, leaked secrets (redacted),
 * and a missing verified-commands block. Anything ambiguous is left alone
 * and reported in `skipped`, never guessed.
 */

export interface FixEdit {
  kind: 'stale-version' | 'stale-command' | 'secret' | 'commands-block'
  title: string
}

export interface FixResult {
  fixed: string
  edits: FixEdit[]
  skipped: string[]
  changed: boolean
}

const BUILTIN = new Set(['install','ci','add','remove','update','audit','init','exec','dlx','create','publish','link','outdated','why','info','view','pack','version','help','run','test','start','restart','stop'])

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Exactly one plausible replacement script for a stale name, else null. */
function replacementFor(stale: string, scripts: Record<string, string>): string | null {
  const names = Object.keys(scripts)
  const candidates = names.filter(
    n => n.startsWith(`${stale}:`) || n.startsWith(`${stale}-`) || stale.startsWith(`${n}:`),
  )
  return candidates.length === 1 ? (candidates[0] ?? null) : null
}

export function applyFixes(scan: ScanResult, context: string): FixResult {
  let fixed = context
  const edits: FixEdit[] = []
  const skipped: string[] = []
  if (!context.trim()) return { fixed, edits, skipped, changed: false }

  // 1. Stale version mentions: "Next.js 14" -> "Next.js 15"
  for (const d of scan.detected) {
    const toolName = TOOLS.find(t => t.id === d.toolId)?.name ?? d.name
    if (!toolName || !d.major) continue
    const re = new RegExp(`(${escapeRe(toolName)}\\s*v?)(\\d+)`, 'gi')
    let hit = false
    fixed = fixed.replace(re, (whole, prefix: string, major: string) => {
      if (major === d.major) return whole
      hit = true
      return `${prefix}${d.major}`
    })
    if (hit) edits.push({ kind: 'stale-version', title: `Updated ${toolName} version to ${d.major}` })
  }

  // 2. Stale script mentions with one plausible replacement.
  if (scan.ecosystem === 'javascript') {
    const mentioned = new Set<string>()
    for (const m of fixed.matchAll(/\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?([A-Za-z0-9][\w:./-]*)/g)) {
      const name = (m[1] ?? '').replace(/[.,;)\]]+$/, '')
      if (!BUILTIN.has(name)) mentioned.add(name)
    }
    for (const m of fixed.matchAll(/\bnpm\s+(test|start)\b/g)) if (m[1]) mentioned.add(m[1])
    const pm = scan.packageManager
    for (const name of mentioned) {
      if (name in scan.scripts) continue
      const replacement = replacementFor(name, scan.scripts)
      if (!replacement) {
        skipped.push(`"${name}" has no obvious replacement script — left for you to decide`)
        continue
      }
      const runCmd = pm === 'npm' ? `npm run ${replacement}` : `${pm} ${replacement}`
      const re = new RegExp(`\\b(?:npm|pnpm|yarn|bun)\\s+(?:run\\s+)?${escapeRe(name)}\\b`, 'g')
      fixed = fixed.replace(re, runCmd)
      edits.push({ kind: 'stale-command', title: `Replaced stale "${name}" with "${runCmd}"` })
    }
  }

  // 3. Redact possible secrets.
  const secretRe = /((?:api[_-]?key|secret|password|token)\s*[:=]\s*['"])[^'"]{8,}(['"])/gi
  if (secretRe.test(fixed)) {
    fixed = fixed.replace(secretRe, '$1<redacted — rotate this credential>$2')
    edits.push({ kind: 'secret', title: 'Redacted a possible secret (rotate it — it was in a context file)' })
  }

  // 4. Missing verified-commands block.
  if (!/npm|pnpm|yarn|bun|make|cargo|pytest|go test|ruff|mypy/.test(fixed)) {
    const commands = verifiedCommands(scan)
    if (commands.length > 0) {
      const block = [
        '',
        '## Verified commands',
        '',
        '```bash',
        ...commands.map(c => `${c.command.padEnd(32)}# ${c.label}`),
        '```',
        '',
      ].join('\n')
      fixed = `${fixed.replace(/\s*$/, '')}\n${block}`
      edits.push({ kind: 'commands-block', title: 'Added verified commands block from your manifest' })
    }
  }

  return { fixed, edits, skipped, changed: fixed !== context }
}

export interface DiffLine {
  type: 'same' | 'add' | 'del'
  text: string
}

/** Line diff (LCS) trimmed to hunks with 2 lines of context. */
export function diffLines(before: string, after: string): DiffLine[] {
  const a = before.split('\n')
  const b = after.split('\n')
  const n = a.length
  const m = b.length
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0))
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i]![j] = a[i] === b[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!)
    }
  }
  const all: DiffLine[] = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (a[i] === b[j]) { all.push({ type: 'same', text: a[i]! }); i++; j++ }
    else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) { all.push({ type: 'del', text: a[i]! }); i++ }
    else { all.push({ type: 'add', text: b[j]! }); j++ }
  }
  while (i < n) { all.push({ type: 'del', text: a[i]! }); i++ }
  while (j < m) { all.push({ type: 'add', text: b[j]! }); j++ }

  // Keep changed lines plus 2 lines of context; collapse the rest.
  const keep = new Set<number>()
  all.forEach((line, idx) => {
    if (line.type !== 'same') for (let k = idx - 2; k <= idx + 2; k++) if (k >= 0 && k < all.length) keep.add(k)
  })
  const out: DiffLine[] = []
  let collapsed = false
  all.forEach((line, idx) => {
    if (keep.has(idx)) { out.push(line); collapsed = false }
    else if (!collapsed) { out.push({ type: 'same', text: '…' }); collapsed = true }
  })
  return out
}

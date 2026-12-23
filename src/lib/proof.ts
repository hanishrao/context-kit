import { TOOLS } from '../data/tools'
import type { ScanResult } from './scan'
import { verifiedCommands } from './scan'

/**
 * Before/after proof.
 *
 * Honest scope: this does NOT run an LLM. It runs the deterministic
 * questions an agent must answer correctly on day one — "how do I test?",
 * "what version is this?", "when am I done?", "what must I not touch?" —
 * against (a) the user's existing context (or none) and (b) the generated
 * AGENTS.md, using package.json as ground truth. A check passes only if
 * the context file itself contains the correct, current answer.
 */

export interface ProofCheck {
  id: string
  /** The day-one agent task, phrased as the agent would face it */
  task: string
  before: boolean
  after: boolean
  /** Ground-truth answer from package.json */
  truth: string
}

export interface ProofResult {
  checks: ProofCheck[]
  beforeScore: number
  afterScore: number
  beforeTokens: number
  afterTokens: number
  /** True when the user pasted an existing context file to compare against */
  hadExisting: boolean
}

const estTokens = (text: string) => Math.ceil(text.length / 4)

function mentionsCommand(text: string, command: string, script: string): boolean {
  if (!text) return false
  if (text.includes(command)) return true
  // Accept equivalent spellings: "pnpm run test", "npm test", "`test` script"
  if (script && new RegExp(`(npm|pnpm|yarn|bun)( run)? ${script}\\b`).test(text)) return true
  return false
}

export function compareProof(scan: ScanResult, existingContext: string, generatedAgentsMd: string): ProofResult {
  const before = existingContext.trim()
  const after = generatedAgentsMd
  const commands = verifiedCommands(scan)
  const checks: ProofCheck[] = []

  // 1. Each verified command the agent needs
  for (const c of commands.filter(c => ['dev', 'test', 'lint', 'typecheck', 'build'].includes(c.label))) {
    checks.push({
      id: `cmd-${c.label}`,
      task: `Run the ${c.label} command without guessing`,
      before: mentionsCommand(before, c.command, c.script),
      after: mentionsCommand(after, c.command, c.script),
      truth: c.command,
    })
  }

  // 2. Correct major versions for detected tools (and no stale ones)
  for (const d of scan.detected.filter(d => d.major)) {
    const toolName = TOOLS.find(t => t.id === d.toolId)?.name ?? d.name
    if (!toolName) continue
    const nameRe = toolName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const correct = new RegExp(`${nameRe}\\s*v?${d.major}\\b`, 'i')
    const anyVersion = new RegExp(`${nameRe}\\s*v?(\\d+)`, 'i')
    const verdict = (text: string) => {
      if (!text) return false
      const m = text.match(anyVersion)
      if (m?.[1] && m[1] !== d.major) return false // stale beats absent
      return correct.test(text)
    }
    checks.push({
      id: `version-${d.toolId}`,
      task: `Write ${toolName} ${d.major}-era code (not an older version)`,
      before: verdict(before),
      after: verdict(after),
      truth: `${toolName} ${d.major} (${d.via}@${d.range})`,
    })
  }

  // 3. Definition of done
  const doneRe = /definition of done|done when|before (finishing|committing|opening a pr)/i
  checks.push({
    id: 'done',
    task: 'Know when a change is actually done',
    before: doneRe.test(before),
    after: doneRe.test(after),
    truth: commands.filter(c => ['lint', 'typecheck', 'test', 'build'].includes(c.label)).map(c => c.command).join(' + ') || 'verified commands pass',
  })

  // 4. Boundaries / do-not-touch
  const boundaryRe = /do not (edit|commit|touch)|never (edit|commit)|lockfile|\.env/i
  checks.push({
    id: 'boundaries',
    task: 'Avoid editing lockfiles, build output, or secrets',
    before: boundaryRe.test(before),
    after: boundaryRe.test(after),
    truth: 'lockfiles, dist/, coverage/, .env* are off-limits',
  })

  // 5. Lean enough to actually be read every session
  const lean = (text: string) => text.length > 0 && text.split('\n').length <= 200 && text.length <= 8000
  checks.push({
    id: 'lean',
    task: 'Context is lean enough to load every session',
    before: lean(before),
    after: lean(after),
    truth: '≤200 lines / ≤8k chars',
  })

  const score = (key: 'before' | 'after') =>
    checks.length === 0 ? 0 : Math.round((checks.filter(c => c[key]).length / checks.length) * 100)

  return {
    checks,
    beforeScore: score('before'),
    afterScore: score('after'),
    beforeTokens: estTokens(before),
    afterTokens: estTokens(after),
    hadExisting: before.length > 0,
  }
}

import { useMemo, useState } from 'react'
import { ScanSearch, Stethoscope, CheckCircle2, AlertTriangle, Info, XCircle } from 'lucide-react'
import type { Tool } from '../data/tools'
import { TOOLS } from '../data/tools'
import type { ScanResult, DoctorFinding } from '../lib/scan'
import { parsePackageJson, runDoctor, doctorScore, generateAgentSetup } from '../lib/scan'
import type { ProofResult } from '../lib/proof'
import { compareProof } from '../lib/proof'

interface Props {
  onApply: (tools: Tool[], versions: Record<string, string>, projectName: string, scan: ScanResult) => void
}

const SEVERITY_ICON = {
  critical: <XCircle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" aria-hidden="true" />,
  warning: <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" aria-hidden="true" />,
  info: <Info className="w-4 h-4 text-zinc-400 shrink-0 mt-0.5" aria-hidden="true" />,
} as const

export default function ScanPanel({ onApply }: Props) {
  const [pkgText, setPkgText] = useState('')
  const [contextText, setContextText] = useState('')
  const [scan, setScan] = useState<ScanResult | null>(null)
  const [findings, setFindings] = useState<DoctorFinding[]>([])
  const [error, setError] = useState<string | null>(null)
  const [applied, setApplied] = useState(false)
  const [proof, setProof] = useState<ProofResult | null>(null)

  const score = useMemo(() => (scan ? doctorScore(findings) : null), [scan, findings])

  function handleScan() {
    setError(null)
    setApplied(false)
    try {
      const result = parsePackageJson(pkgText)
      setScan(result)
      setFindings(runDoctor(result, contextText))
      const tools = TOOLS.filter(t => result.detected.some(d => d.toolId === t.id))
      const generated = generateAgentSetup(result, tools, result.projectName)[0]?.content ?? ''
      setProof(compareProof(result, contextText, generated))
    } catch (err) {
      setScan(null)
      setFindings([])
      setProof(null)
      setError(err instanceof Error ? err.message : 'Could not parse package.json')
    }
  }

  function handleApply() {
    if (!scan) return
    const tools = TOOLS.filter(t => scan.detected.some(d => d.toolId === t.id))
    const versions: Record<string, string> = {}
    for (const d of scan.detected) {
      const tool = TOOLS.find(t => t.id === d.toolId)
      if (tool?.versions?.includes(d.major)) versions[d.toolId] = d.major
    }
    onApply(tools, versions, scan.projectName, scan)
    setApplied(true)
  }

  return (
    <section
      className="mb-8 p-5 bg-white dark:bg-zinc-900 border border-violet-200 dark:border-violet-900/60 rounded-2xl"
      aria-label="Scan your repo"
    >
      <h2 className="text-lg font-bold text-zinc-900 dark:text-white flex items-center gap-2">
        <ScanSearch className="w-5 h-5 text-violet-500" aria-hidden="true" />
        Scan your repo — don&apos;t pick from a list
      </h2>
      <p className="text-sm text-zinc-600 dark:text-zinc-400 mt-1">
        Paste your <code className="text-violet-600 dark:text-violet-400">package.json</code>. We detect your stack
        with exact versions, run doctor checks, and generate a verified{' '}
        <code className="text-violet-600 dark:text-violet-400">AGENTS.md</code> + manifest using only commands that
        actually exist in your scripts. Nothing leaves your browser.
      </p>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
        <div>
          <label htmlFor="scan-package-json" className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
            package.json
          </label>
          <textarea
            id="scan-package-json"
            value={pkgText}
            onChange={e => setPkgText(e.target.value)}
            rows={7}
            placeholder={'{\n  "name": "my-app",\n  "scripts": { ... },\n  "dependencies": { ... }\n}'}
            className="mt-1.5 w-full bg-zinc-50 dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-800 rounded-lg px-3 py-2 text-sm font-mono text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-violet-500 transition-colors"
          />
        </div>
        <div>
          <label htmlFor="scan-existing-context" className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
            Existing AGENTS.md / CLAUDE.md <span className="text-zinc-400 font-normal">(optional — doctor checks it)</span>
          </label>
          <textarea
            id="scan-existing-context"
            value={contextText}
            onChange={e => setContextText(e.target.value)}
            rows={7}
            placeholder="Paste your current context file to check for stale versions, bloat, and missing commands…"
            className="mt-1.5 w-full bg-zinc-50 dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-800 rounded-lg px-3 py-2 text-sm font-mono text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-violet-500 transition-colors"
          />
        </div>
      </div>

      <div className="flex items-center gap-3 mt-4">
        <button
          type="button"
          onClick={handleScan}
          disabled={!pkgText.trim()}
          className="flex items-center gap-2 px-5 py-2.5 bg-violet-600 hover:bg-violet-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-sm font-medium rounded-lg transition-colors"
        >
          <Stethoscope className="w-4 h-4" aria-hidden="true" />
          Scan + run doctor
        </button>
        {error && (
          <p className="text-sm text-red-600 dark:text-red-400" role="alert">{error}</p>
        )}
      </div>

      {scan && score !== null && (
        <div className="mt-5 space-y-4" aria-live="polite">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`px-2.5 py-1 rounded-full text-sm font-bold ${
                score >= 80
                  ? 'bg-green-100 dark:bg-green-950/50 text-green-700 dark:text-green-300'
                  : score >= 50
                  ? 'bg-amber-100 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300'
                  : 'bg-red-100 dark:bg-red-950/50 text-red-700 dark:text-red-300'
              }`}
            >
              Doctor score {score}/100
            </span>
            {scan.detected.map(d => {
              const tool = TOOLS.find(t => t.id === d.toolId)
              return (
                <span
                  key={d.toolId}
                  className="px-2.5 py-1 rounded-full text-sm bg-violet-100 dark:bg-violet-950/50 text-violet-700 dark:text-violet-300"
                >
                  {tool?.emoji} {tool?.name} {d.major}
                </span>
              )
            })}
            {scan.detected.length === 0 && (
              <span className="text-sm text-zinc-500 dark:text-zinc-400">No known tools detected</span>
            )}
          </div>

          {findings.length > 0 ? (
            <ul className="space-y-2.5">
              {findings.map((f, i) => (
                <li key={i} className="flex gap-2.5 text-sm">
                  {SEVERITY_ICON[f.severity]}
                  <div>
                    <p className="font-medium text-zinc-800 dark:text-zinc-200">{f.title}</p>
                    <p className="text-zinc-600 dark:text-zinc-400">{f.detail}</p>
                    <p className="text-zinc-500 dark:text-zinc-500">Fix: {f.fix}</p>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="flex items-center gap-2 text-sm text-green-700 dark:text-green-300">
              <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
              No doctor findings — your setup is in good shape.
            </p>
          )}


          {proof && (
            <div className="p-4 bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl">
              <p className="text-sm font-bold text-zinc-900 dark:text-white">
                Before / after proof — agent readiness {proof.beforeScore}% → {proof.afterScore}%
              </p>
              <p className="text-xs text-zinc-500 dark:text-zinc-500 mt-1">
                Day-one agent tasks checked against your package.json as ground truth.
                {proof.hadExisting
                  ? ' Before = your pasted context file.'
                  : ' Before = no context file (agent guesses).'}{' '}
                After = the generated AGENTS.md. This is a deterministic check, not an LLM run.
              </p>
              <table className="w-full text-sm mt-3">
                <thead>
                  <tr className="text-left text-zinc-500 dark:text-zinc-400">
                    <th className="py-1 pr-2 font-medium">Agent task</th>
                    <th className="py-1 px-2 font-medium">Before</th>
                    <th className="py-1 px-2 font-medium">After</th>
                    <th className="py-1 pl-2 font-medium hidden md:table-cell">Ground truth</th>
                  </tr>
                </thead>
                <tbody>
                  {proof.checks.map(c => (
                    <tr key={c.id} className="border-t border-zinc-200/70 dark:border-zinc-800/70">
                      <td className="py-1.5 pr-2 text-zinc-700 dark:text-zinc-300">{c.task}</td>
                      <td className="py-1.5 px-2">{c.before ? '✅' : '❌'}</td>
                      <td className="py-1.5 px-2">{c.after ? '✅' : '❌'}</td>
                      <td className="py-1.5 pl-2 text-zinc-500 dark:text-zinc-500 font-mono text-xs hidden md:table-cell">{c.truth}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="text-xs text-zinc-500 dark:text-zinc-500 mt-2">
                Context size: ~{proof.beforeTokens.toLocaleString()} tokens before → ~{proof.afterTokens.toLocaleString()} after, loaded every session.
              </p>
            </div>
          )}

          <button
            type="button"
            onClick={handleApply}
            disabled={scan.detected.length === 0}
            className="flex items-center gap-2 px-5 py-2.5 bg-zinc-900 dark:bg-white hover:bg-zinc-700 dark:hover:bg-zinc-200 disabled:opacity-40 disabled:cursor-not-allowed text-white dark:text-zinc-900 text-sm font-medium rounded-lg transition-colors"
          >
            {applied ? 'Applied ✓ — adjust below if needed' : 'Use detected stack + verified AGENTS.md'}
          </button>
          <p className="text-xs text-zinc-500 dark:text-zinc-500">
            Your zip will include AGENTS.md, .context-kit/manifest.json and scripts/verify-agent-context.mjs,
            built only from commands that exist in your package.json.
          </p>
        </div>
      )}
    </section>
  )
}

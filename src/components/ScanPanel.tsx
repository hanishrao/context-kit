import { useEffect, useMemo, useRef, useState } from 'react'
import { ScanSearch, Stethoscope, CheckCircle2, AlertTriangle, Info, XCircle } from 'lucide-react'
import type { Tool } from '../data/tools'
import { TOOLS } from '../data/tools'
import type { ScanResult, DoctorFinding } from '../lib/scan'
import { parseManifest, runDoctor, doctorScore, generateAgentSetup, applyLockfile } from '../lib/scan'
import type { ProofResult } from '../lib/proof'
import { compareProof } from '../lib/proof'
import type { SkillRecommendation } from '../lib/skills'
import { recommendSkills, skillConflicts } from '../lib/skills'
import { applyFixes, diffLines } from '../lib/fixit'
import { parseRepoRef, fetchRepo } from '../lib/github'
import { badgeSvg, badgeMarkdown, reportCardSvg, shareText } from '../lib/badge'

interface Props {
  onApply: (tools: Tool[], versions: Record<string, string>, projectName: string, scan: ScanResult, skillIds: string[]) => void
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
  const [recommendations, setRecommendations] = useState<SkillRecommendation[]>([])
  const [selectedSkills, setSelectedSkills] = useState<string[]>([])
  const [copiedFix, setCopiedFix] = useState(false)
  const [repoInput, setRepoInput] = useState('')
  const [repoBusy, setRepoBusy] = useState(false)
  const [repoNote, setRepoNote] = useState<string | null>(null)
  const [copiedShare, setCopiedShare] = useState(false)
  const [copiedBadge, setCopiedBadge] = useState(false)
  const [copiedPost, setCopiedPost] = useState(false)
  const [candidates, setCandidates] = useState<string[]>([])

  const score = useMemo(() => (scan ? doctorScore(findings) : null), [scan, findings])
  const repoRef = useMemo(() => parseRepoRef(repoInput), [repoInput])
  const repoSlug = repoRef ? `${repoRef.owner}/${repoRef.repo}` : undefined
  const reportData = useMemo(
    () =>
      scan && score !== null
        ? {
            project: repoSlug ?? scan.projectName,
            score,
            findings,
            stack: scan.detected.map(d => `${TOOLS.find(t => t.id === d.toolId)?.name ?? d.name ?? d.toolId} ${d.major}`),
          }
        : null,
    [scan, score, findings, repoSlug],
  )
  const fixit = useMemo(
    () => (scan && contextText.trim() ? applyFixes(scan, contextText) : null),
    [scan, contextText],
  )

  function runScan(manifestText: string, ctxText: string, lockfileText = '', lockfileFile: string | null = null, structure: string[] = []) {
    setError(null)
    setApplied(false)
    try {
      const parsed = parseManifest(manifestText)
      const withLock = lockfileFile && lockfileText ? applyLockfile(parsed, lockfileText, lockfileFile) : parsed
      const result = structure.length ? { ...withLock, structure } : withLock
      setScan(result)
      setFindings(runDoctor(result, ctxText))
      const tools = TOOLS.filter(t => result.detected.some(d => d.toolId === t.id))
      const generated = generateAgentSetup(result, tools, result.projectName)[0]?.content ?? ''
      setProof(compareProof(result, ctxText, generated))
      const recs = recommendSkills(result, runDoctor(result, ctxText))
      setRecommendations(recs)
      setSelectedSkills(recs.slice(0, 3).map(r => r.skill.id))
    } catch (err) {
      setScan(null)
      setFindings([])
      setProof(null)
      setRecommendations([])
      setSelectedSkills([])
      setError(err instanceof Error ? err.message : 'Could not parse package.json')
    }
  }


  function handleScan() {
    runScan(pkgText, contextText)
  }

  async function handleRepoScan(input: string, subpath = '') {
    const ref = parseRepoRef(input)
    if (!ref) {
      setError('Paste a GitHub repo URL or owner/repo, e.g. hanishrao/context-kit')
      return
    }
    setRepoBusy(true)
    setError(null)
    setRepoNote(null)
    try {
      const fetched = await fetchRepo(ref, fetch, subpath)
      setPkgText(fetched.manifestText)
      setContextText(fetched.contextText)
      setCandidates(fetched.candidates)
      setRepoNote(
        `Fetched ${fetched.path ? `${fetched.path}/` : ''}${fetched.manifestFile}${fetched.contextFile ? ` + ${fetched.contextFile}` : ' (no AGENTS.md/CLAUDE.md found)'} from ${ref.owner}/${ref.repo}`,
      )
      const url = new URL(window.location.href)
      url.searchParams.set('repo', `${ref.owner}/${ref.repo}`)
      window.history.replaceState(null, '', url)
      runScan(fetched.manifestText, fetched.contextText, fetched.lockfileText, fetched.lockfileFile, fetched.structure)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not fetch that repo')
    } finally {
      setRepoBusy(false)
    }
  }

  const autoScanned = useRef(false)
  useEffect(() => {
    if (autoScanned.current) return
    autoScanned.current = true
    const repo = new URLSearchParams(window.location.search).get('repo')
    if (repo) {
      setRepoInput(repo)
      void handleRepoScan(repo)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function handleApply() {
    if (!scan) return
    const tools = TOOLS.filter(t => scan.detected.some(d => d.toolId === t.id))
    const versions: Record<string, string> = {}
    for (const d of scan.detected) {
      const tool = TOOLS.find(t => t.id === d.toolId)
      if (tool?.versions?.includes(d.major)) versions[d.toolId] = d.major
    }
    onApply(tools, versions, scan.projectName, scan, selectedSkills)
    setApplied(true)
  }

  function downloadSvg(filename: string, svg: string) {
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    a.click()
    URL.revokeObjectURL(url)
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
        Paste your manifest — <code className="text-violet-600 dark:text-violet-400">package.json</code>, pyproject.toml, requirements.txt, go.mod, or Cargo.toml. We detect your stack
        with exact versions, run doctor checks, and generate a verified{' '}
        <code className="text-violet-600 dark:text-violet-400">AGENTS.md</code> + manifest using only commands that
        actually declared in your manifest. Nothing leaves your browser.
      </p>
      <p className="text-sm text-zinc-600 dark:text-zinc-400 mt-2">
        Prefer the terminal?{' '}
        <code className="text-violet-600 dark:text-violet-400">npx @raohanish/contextkit doctor</code> — same
        doctor, zero dependencies, CI-friendly exit codes.
      </p>


      <div className="flex flex-col sm:flex-row gap-2 mt-4">
        <input
          id="scan-repo"
          value={repoInput}
          onChange={e => setRepoInput(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') void handleRepoScan(repoInput) }}
          placeholder="github.com/owner/repo — one-click scan, no pasting"
          aria-label="GitHub repo URL"
          className="flex-1 bg-zinc-50 dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-800 rounded-lg px-3 py-2.5 text-sm font-mono text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-violet-500 transition-colors"
        />
        <button
          type="button"
          onClick={() => void handleRepoScan(repoInput)}
          disabled={repoBusy || !repoInput.trim()}
          className="px-5 py-2.5 bg-violet-600 hover:bg-violet-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-sm font-medium rounded-lg transition-colors"
        >
          {repoBusy ? 'Fetching…' : 'Scan repo'}
        </button>
        {repoNote && (
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard?.writeText(window.location.href)
              setCopiedShare(true)
            }}
            className="px-4 py-2.5 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-100 text-sm font-medium rounded-lg transition-colors"
          >
            {copiedShare ? 'Share link copied ✓' : 'Copy share link'}
          </button>
        )}
      </div>
      {repoNote && <p className="text-xs text-zinc-500 dark:text-zinc-500 mt-2">{repoNote} · public repos only, fetched in your browser.</p>}
      {candidates.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 mt-2">
          <span className="text-xs text-zinc-500 dark:text-zinc-500">Monorepo packages:</span>
          {candidates.slice(0, 12).map(c => (
            <button
              key={c}
              type="button"
              onClick={() => void handleRepoScan(repoInput, c.split('/').slice(0, -1).join('/'))}
              className="px-2 py-0.5 text-xs font-mono bg-violet-100 dark:bg-violet-950/50 text-violet-700 dark:text-violet-300 rounded-full hover:bg-violet-200 dark:hover:bg-violet-900/60"
            >
              {c}
            </button>
          ))}
        </div>
      )}
      <p className="text-xs text-zinc-400 dark:text-zinc-600 mt-3">— or paste manually —</p>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
        <div>
          <label htmlFor="scan-manifest" className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
            Manifest (package.json / pyproject.toml / go.mod / Cargo.toml)
          </label>
          <textarea
            id="scan-manifest"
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
                  {tool?.emoji ?? '🧩'} {tool?.name ?? d.name ?? d.toolId} {d.major}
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


          {fixit && (fixit.changed || fixit.skipped.length > 0) && (
            <div className="p-4 bg-zinc-950 border border-zinc-800 rounded-xl">
              <p className="text-sm font-bold text-white">
                Fix-it preview — {fixit.edits.length} deterministic edit{fixit.edits.length !== 1 ? 's' : ''}, nothing guessed
              </p>
              <ul className="text-xs text-zinc-400 mt-1 space-y-0.5">
                {fixit.edits.map((e, i) => <li key={i}>✓ {e.title}</li>)}
                {fixit.skipped.map((s, i) => <li key={`s${i}`}>⚠ Skipped: {s}</li>)}
              </ul>
              {fixit.changed && (
                <>
                  <pre className="mt-3 text-xs font-mono overflow-x-auto rounded-lg bg-black/60 p-3 leading-relaxed" aria-label="Fix-it diff preview">
                    {diffLines(contextText, fixit.fixed).map((line, i) => (
                      <div
                        key={i}
                        className={
                          line.type === 'add'
                            ? 'bg-green-950/70 text-green-300'
                            : line.type === 'del'
                            ? 'bg-red-950/70 text-red-300'
                            : 'text-zinc-500'
                        }
                      >
                        {line.type === 'add' ? '+ ' : line.type === 'del' ? '- ' : '  '}
                        {line.text || ' '}
                      </div>
                    ))}
                  </pre>
                  <div className="flex flex-wrap gap-2 mt-3">
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(fixit.fixed)
                        setCopiedFix(true)
                      }}
                      className="px-4 py-2 bg-violet-600 hover:bg-violet-500 text-white text-sm font-medium rounded-lg transition-colors"
                    >
                      {copiedFix ? 'Copied ✓' : 'Copy fixed context'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setContextText(fixit.fixed)}
                      className="px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-sm font-medium rounded-lg transition-colors"
                    >
                      Use fixed version above
                    </button>
                  </div>
                  <p className="text-xs text-zinc-500 mt-2">
                    Same in the terminal: <code>npx @raohanish/contextkit doctor --fix</code> previews,{' '}
                    <code>--fix --write</code> applies.
                  </p>
                </>
              )}
            </div>
          )}

          {proof && (
            <div className="p-4 bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl">
              <p className="text-sm font-bold text-zinc-900 dark:text-white">
                Before / after proof — agent readiness {proof.beforeScore}% → {proof.afterScore}%
              </p>
              <p className="text-xs text-zinc-500 dark:text-zinc-500 mt-1">
                Day-one agent tasks checked against your manifest as ground truth.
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


          {recommendations.length > 0 && (
            <div className="p-4 bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl">
              <p className="text-sm font-bold text-zinc-900 dark:text-white">Vetted skills shortlist</p>
              <p className="text-xs text-zinc-500 dark:text-zinc-500 mt-1">
                First-party, human-written skills — no crawled marketplace code. Every skill declares its
                permissions; none bundle scripts, need network, or ask for secrets. Customised with your
                versions and commands, installed as .claude/skills/&lt;name&gt;/SKILL.md.
              </p>
              <ul className="mt-3 space-y-2.5">
                {recommendations.map(({ skill, why }) => (
                  <li key={skill.id}>
                    <label className="flex gap-2.5 text-sm cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selectedSkills.includes(skill.id)}
                        onChange={e =>
                          setSelectedSkills(prev =>
                            e.target.checked ? [...prev, skill.id] : prev.filter(id => id !== skill.id),
                          )
                        }
                        className="mt-1 accent-violet-600"
                        aria-label={`Include ${skill.name} skill`}
                      />
                      <span>
                        <span className="font-medium text-zinc-800 dark:text-zinc-200">{skill.name}</span>
                        <span className="text-zinc-500 dark:text-zinc-500">
                          {' '}· ~{skill.tokenEstimate} tokens · {skill.permissions.join(', ')}
                        </span>
                        <span className="block text-zinc-600 dark:text-zinc-400">{skill.description}</span>
                        <span className="block text-xs text-violet-600 dark:text-violet-400">Why: {why.join('; ')}</span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
              {skillConflicts(selectedSkills).map(([a, b]) => (
                <p key={`${a}-${b}`} className="text-xs text-amber-600 dark:text-amber-400 mt-2" role="alert">
                  ⚠️ {a} and {b} overlap — picking both wastes tokens; keep one.
                </p>
              ))}
              <p className="text-xs text-zinc-500 dark:text-zinc-500 mt-2">
                Selected: {selectedSkills.length} skill{selectedSkills.length !== 1 ? 's' : ''} · ~
                {recommendations
                  .filter(r => selectedSkills.includes(r.skill.id))
                  .reduce((sum, r) => sum + r.skill.tokenEstimate, 0)
                  .toLocaleString()}{' '}
                tokens when loaded. Fewer, sharper skills beat a pile of generic ones.
              </p>
            </div>
          )}


          {reportData && (
            <div className="p-4 bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl">
              <p className="text-sm font-bold text-zinc-900 dark:text-white">Score badge + report card</p>
              <p className="text-xs text-zinc-500 dark:text-zinc-500 mt-1">
                Static SVG from your real score — no backend, no tracking. Commit the badge to your repo;
                refresh it with <code>npx @raohanish/contextkit doctor --badge --write</code>.
              </p>
              <div className="flex flex-wrap items-center gap-3 mt-3">
                <img
                  src={`data:image/svg+xml;utf8,${encodeURIComponent(badgeSvg(reportData.score))}`}
                  alt={`Agent context score badge: ${reportData.score}/100`}
                  height={20}
                />
                <button
                  type="button"
                  onClick={() => downloadSvg('context-kit-badge.svg', badgeSvg(reportData.score))}
                  className="px-3 py-1.5 bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 text-xs font-medium rounded-lg"
                >
                  Download badge.svg
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(badgeMarkdown(reportData.score, repoSlug))
                    setCopiedBadge(true)
                  }}
                  className="px-3 py-1.5 bg-zinc-100 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-100 text-xs font-medium rounded-lg"
                >
                  {copiedBadge ? 'Markdown copied ✓' : 'Copy README markdown'}
                </button>
              </div>
              <img
                src={`data:image/svg+xml;utf8,${encodeURIComponent(reportCardSvg(reportData))}`}
                alt={`Report card: ${reportData.project} scored ${reportData.score}/100`}
                className="mt-3 w-full max-w-xl rounded-lg border border-zinc-200 dark:border-zinc-800"
              />
              <div className="flex flex-wrap gap-2 mt-3">
                <button
                  type="button"
                  onClick={() => downloadSvg('context-kit-report.svg', reportCardSvg(reportData))}
                  className="px-3 py-1.5 bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 text-xs font-medium rounded-lg"
                >
                  Download report card
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(shareText(reportData, repoSlug))
                    setCopiedPost(true)
                  }}
                  className="px-3 py-1.5 bg-zinc-100 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-100 text-xs font-medium rounded-lg"
                >
                  {copiedPost ? 'Post copied ✓' : 'Copy share post'}
                </button>
              </div>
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
            built only from commands declared in your manifest.
          </p>
        </div>
      )}
    </section>
  )
}

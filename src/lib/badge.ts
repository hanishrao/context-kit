/**
 * Score badge + shareable report card. Static SVG generated from the real
 * doctor result — no backend, no tracking. Commit the badge and re-run
 * `doctor --badge --write` (or in CI) to refresh it.
 */

export function scoreColor(score: number): string {
  if (score >= 80) return '#16a34a'
  if (score >= 50) return '#d97706'
  return '#dc2626'
}

function escapeXml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/** shields.io-style flat badge: "agent context | 92/100" */
export function badgeSvg(score: number): string {
  const label = 'agent context'
  const value = `${score}/100`
  const labelW = 86
  const valueW = 52
  const w = labelW + valueW
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="20" role="img" aria-label="${label}: ${value}">
  <title>${label}: ${value}</title>
  <rect width="${labelW}" height="20" fill="#3f3f46"/>
  <rect x="${labelW}" width="${valueW}" height="20" fill="${scoreColor(score)}"/>
  <text x="${labelW / 2}" y="14" fill="#fff" font-family="Verdana,Geneva,sans-serif" font-size="11" text-anchor="middle">${label}</text>
  <text x="${labelW + valueW / 2}" y="14" fill="#fff" font-family="Verdana,Geneva,sans-serif" font-size="11" font-weight="bold" text-anchor="middle">${value}</text>
</svg>
`
}

export function badgeMarkdown(score: number, repo?: string): string {
  const link = repo
    ? `https://ck.collectiveai.tools/?repo=${repo}`
    : 'https://ck.collectiveai.tools'
  return `[![Agent context score: ${score}/100](context-kit-badge.svg)](${link})`
}

export interface ReportCardData {
  project: string
  score: number
  findings: { severity: string; title: string }[]
  stack: string[]
}

/** 1200x630 shareable card (OG size) as standalone SVG. */
export function reportCardSvg(data: ReportCardData): string {
  const color = scoreColor(data.score)
  const top = data.findings.slice(0, 4)
  const findingLines = top.length
    ? top.map((f, i) => {
        const icon = f.severity === 'critical' ? '✗' : f.severity === 'warning' ? '⚠' : 'ℹ'
        const title = f.title.length > 64 ? `${f.title.slice(0, 63)}…` : f.title
        return `<text x="80" y="${356 + i * 44}" fill="#d4d4d8" font-family="Verdana,Geneva,sans-serif" font-size="24">${icon} ${escapeXml(title)}</text>`
      }).join('\n  ')
    : `<text x="80" y="356" fill="#4ade80" font-family="Verdana,Geneva,sans-serif" font-size="24">✓ No doctor findings — setup is in good shape</text>`
  const stack = data.stack.slice(0, 6).join(' · ')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" role="img" aria-label="Agent context score ${data.score}/100 for ${escapeXml(data.project)}">
  <rect width="1200" height="630" fill="#09090b"/>
  <rect width="1200" height="10" fill="#7c3aed"/>
  <text x="80" y="96" fill="#a78bfa" font-family="Verdana,Geneva,sans-serif" font-size="26" font-weight="bold">context-kit · Agent Setup Doctor</text>
  <text x="80" y="168" fill="#fafafa" font-family="Verdana,Geneva,sans-serif" font-size="52" font-weight="bold">${escapeXml(data.project)}</text>
  <text x="80" y="216" fill="#a1a1aa" font-family="Verdana,Geneva,sans-serif" font-size="24">${escapeXml(stack)}</text>
  <circle cx="1010" cy="180" r="96" fill="none" stroke="${color}" stroke-width="14"/>
  <text x="1010" y="178" fill="#fafafa" font-family="Verdana,Geneva,sans-serif" font-size="64" font-weight="bold" text-anchor="middle">${data.score}</text>
  <text x="1010" y="216" fill="#a1a1aa" font-family="Verdana,Geneva,sans-serif" font-size="22" text-anchor="middle">/ 100</text>
  ${findingLines}
  <text x="80" y="566" fill="#71717a" font-family="Verdana,Geneva,sans-serif" font-size="22">Scan yours: ck.collectiveai.tools · npx @raohanish/contextkit doctor</text>
</svg>
`
}

export function shareText(data: ReportCardData, repo?: string): string {
  const link = repo ? `https://ck.collectiveai.tools/?repo=${repo}` : 'https://ck.collectiveai.tools'
  const worst = data.findings[0]?.title
  return `My agent context scored ${data.score}/100${worst ? ` — top issue: ${worst}` : ''}. Checked with context-kit (deterministic, against my own manifest): ${link}`
}

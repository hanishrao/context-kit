import { describe, it, expect } from 'vitest'
import { parsePackageJson, generateAgentSetup } from './scan'
import { compareProof } from './proof'
import { TOOLS } from '../data/tools'

const PKG = JSON.stringify({
  name: 'acme-saas',
  packageManager: 'pnpm@9.0.0',
  engines: { node: '>=20' },
  scripts: { dev: 'next dev', build: 'next build', test: 'vitest run', lint: 'eslint .' },
  dependencies: { next: '^15.1.0', react: '^19.0.0' },
  devDependencies: { vitest: '^2.0.0', typescript: '^5.7.0' },
})

function generated(scan: ReturnType<typeof parsePackageJson>): string {
  const tools = TOOLS.filter(t => scan.detected.some(d => d.toolId === t.id))
  return generateAgentSetup(scan, tools, scan.projectName)[0]!.content
}

describe('compareProof', () => {
  it('no existing context: before fails, after passes everything', () => {
    const scan = parsePackageJson(PKG)
    const proof = compareProof(scan, '', generated(scan))
    expect(proof.hadExisting).toBe(false)
    expect(proof.beforeScore).toBe(0)
    expect(proof.afterScore).toBe(100)
    expect(proof.checks.every(c => c.after)).toBe(true)
  })

  it('stale existing context fails version + command checks', () => {
    const scan = parsePackageJson(PKG)
    const stale = '# Guide\nWe use Next.js 14 pages router. Be careful and write clean code.\n'
    const proof = compareProof(scan, stale, generated(scan))
    const version = proof.checks.find(c => c.id === 'version-nextjs')
    expect(version?.before).toBe(false)
    expect(version?.after).toBe(true)
    expect(proof.beforeScore).toBeLessThan(proof.afterScore)
  })

  it('good existing context scores well before — proof does not fake a gap', () => {
    const scan = parsePackageJson(PKG)
    const good = [
      '# acme',
      'Next.js 15, React 19, Vitest 2.',
      'Run pnpm dev, pnpm test, pnpm lint, pnpm build.',
      'Definition of done: pnpm lint + pnpm test + pnpm build pass.',
      'Do not edit lockfiles or commit .env files.',
    ].join('\n')
    const proof = compareProof(scan, good, generated(scan))
    expect(proof.beforeScore).toBeGreaterThanOrEqual(80)
  })

  it('reports token estimates for both sides', () => {
    const scan = parsePackageJson(PKG)
    const bloated = 'rule\n'.repeat(2000)
    const proof = compareProof(scan, bloated, generated(scan))
    expect(proof.beforeTokens).toBeGreaterThan(proof.afterTokens)
    expect(proof.checks.find(c => c.id === 'lean')?.before).toBe(false)
  })
})

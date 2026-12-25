import { describe, it, expect } from 'vitest'
import { parsePackageJson, runDoctor, doctorScore, verifiedCommands, generateAgentSetup } from './scan'
import { TOOLS } from '../data/tools'

const NEXT_SAAS = JSON.stringify({
  name: 'acme-saas',
  packageManager: 'pnpm@9.0.0',
  engines: { node: '>=20' },
  scripts: { dev: 'next dev', build: 'next build', test: 'vitest run', lint: 'next lint' },
  dependencies: {
    next: '^15.1.0',
    react: '^19.0.0',
    '@prisma/client': '^6.0.0',
    zod: '^3.23.0',
    stripe: '^17.0.0',
  },
  devDependencies: { typescript: '^5.7.0', vitest: '^2.0.0', prisma: '^6.0.0', tailwindcss: '^3.4.0' },
})

describe('parsePackageJson', () => {
  it('detects tools with exact versions', () => {
    const scan = parsePackageJson(NEXT_SAAS)
    const ids = scan.detected.map(d => d.toolId)
    expect(ids).toContain('nextjs')
    expect(ids).toContain('react')
    expect(ids).toContain('prisma')
    expect(ids).toContain('tailwind')
    expect(scan.detected.find(d => d.toolId === 'nextjs')).toMatchObject({ major: '15', range: '^15.1.0', via: 'next' })
    expect(scan.projectName).toBe('acme-saas')
    expect(scan.packageManager).toBe('pnpm')
    expect(scan.unmapped).toContain('stripe')
  })

  it('rejects invalid JSON with a helpful error', () => {
    expect(() => parsePackageJson('not json')).toThrow(/not valid JSON/)
  })
})

describe('verifiedCommands', () => {
  it('only emits commands whose scripts exist', () => {
    const scan = parsePackageJson(NEXT_SAAS)
    const cmds = verifiedCommands(scan)
    expect(cmds.map(c => c.command)).toContain('pnpm test')
    expect(cmds.map(c => c.label)).not.toContain('typecheck')
    expect(cmds.map(c => c.command)).toContain('pnpm install')
  })
})

describe('runDoctor', () => {
  it('flags missing test/lint/build and placeholder tests', () => {
    const scan = parsePackageJson(JSON.stringify({
      name: 'x',
      scripts: { test: 'echo "Error: no test specified" && exit 1' },
      dependencies: { express: '^4.0.0' },
    }))
    const titles = runDoctor(scan).map(f => f.title)
    expect(titles).toContain('Test script is a placeholder')
    expect(titles).toContain('No lint command')
    expect(titles).toContain('No build command')
    expect(doctorScore(runDoctor(scan))).toBeLessThan(60)
  })

  it('flags stale versions and bloat in existing context', () => {
    const scan = parsePackageJson(NEXT_SAAS)
    const stale = '# Guide\nWe use Next.js 14 with pages router.\nRun npm run dev.\n'
    const findings = runDoctor(scan, stale)
    expect(findings.some(f => f.title.includes('Stale Next.js'))).toBe(true)

    const bloated = Array.from({ length: 300 }, (_, i) => `rule ${i}`).join('\n')
    expect(runDoctor(scan, bloated).some(f => f.title.includes('bloated'))).toBe(true)
  })

  it('flags stale script mentions renamed/removed from package.json', () => {
    const scan = parsePackageJson(NEXT_SAAS)
    const ctx = '# Guide\nRun `npm run test:unit` then `pnpm verify-all`. Install with npm install, check npm audit.\n'
    const findings = runDoctor(scan, ctx)
    const stale = findings.filter(f => f.title.startsWith('Stale command'))
    // test:unit + verify-all flagged (if absent); builtins npm install/audit never flagged
    for (const f of stale) {
      expect(f.title).not.toContain('install')
      expect(f.title).not.toContain('audit')
    }
    const scripts = JSON.parse(NEXT_SAAS).scripts ?? {}
    if (!('test:unit' in scripts)) expect(stale.some(f => f.title.includes('test:unit'))).toBe(true)
    if (!('verify-all' in scripts)) expect(stale.some(f => f.title.includes('verify-all'))).toBe(true)
    // existing scripts are not flagged
    const okCtx = Object.keys(scripts).map(s => `npm run ${s}`).join('\n')
    expect(runDoctor(scan, okCtx).some(f => f.title.startsWith('Stale command'))).toBe(false)
  })

  it('clean project scores high', () => {
    const scan = parsePackageJson(NEXT_SAAS)
    // only warnings: TS without typecheck + unmapped stripe info
    expect(doctorScore(runDoctor(scan))).toBeGreaterThanOrEqual(80)
  })
})

describe('generateAgentSetup', () => {
  it('emits AGENTS.md + manifest + verify script from scanned facts only', () => {
    const scan = parsePackageJson(NEXT_SAAS)
    const tools = TOOLS.filter(t => scan.detected.some(d => d.toolId === t.id))
    const files = generateAgentSetup(scan, tools, 'acme-saas')
    expect(files.map(f => f.path)).toEqual([
      'AGENTS.md',
      '.context-kit/manifest.json',
      'scripts/verify-agent-context.mjs',
      '.github/workflows/context-kit-drift.yml',
    ])
    const agents = files[0]!.content
    expect(agents).toContain('Next.js 15')
    expect(agents).toContain('pnpm test')
    expect(agents).not.toContain('typecheck')
    const manifest = JSON.parse(files[1]!.content) as { commands: Record<string, string>; stack: unknown[] }
    expect(manifest.commands.test).toBe('pnpm test')
    expect(manifest.stack.length).toBeGreaterThan(0)
  })
})

describe('generateAgentSetup stack lines', () => {
  it('does not duplicate detected tools without a selected pack', () => {
    const scan = parsePackageJson(NEXT_SAAS)
    const files = generateAgentSetup(scan, [], 'acme-saas')
    const agents = files[0]?.content ?? ''
    const occurrences = agents.split('next@^15.1.0').length - 1
    expect(occurrences).toBe(1)
  })
})

describe('runDoctor conflicts + token cost', () => {
  const scan = parsePackageJson(NEXT_SAAS)
  it('flags conflicting package managers', () => {
    const findings = runDoctor(scan, 'Run npm install then pnpm install. npm test')
    expect(findings.some(f => f.title.includes('Conflicting package managers'))).toBe(true)
  })
  it('reports token cost as info for small context', () => {
    const findings = runDoctor(scan, 'Run npm test before committing anything at all.')
    const token = findings.find(f => f.title.includes('tokens per session'))
    expect(token?.severity).toBe('info')
  })
  it('flags duplicated rules', () => {
    const rule = '- Always run the full test suite before every single commit'
    const findings = runDoctor(scan, `npm test\n${rule}\n${rule}`)
    expect(findings.some(f => f.title.includes('duplicated rule'))).toBe(true)
  })
})

describe('parseLockfile / applyLockfile', () => {
  it('reads exact versions from package-lock.json', async () => {
    const { parseLockfile, applyLockfile } = await import('./scan')
    const lock = JSON.stringify({ packages: { '': {}, 'node_modules/next': { version: '15.3.2' }, 'node_modules/react': { version: '19.1.0' } } })
    expect(parseLockfile(lock, 'package-lock.json')).toMatchObject({ next: '15.3.2', react: '19.1.0' })
    const scan = applyLockfile(parsePackageJson(NEXT_SAAS), lock, 'package-lock.json')
    expect(scan.detected.find(d => d.toolId === 'nextjs')?.exact).toBe('15.3.2')
  })
  it('reads pnpm and yarn lockfiles', async () => {
    const { parseLockfile } = await import('./scan')
    expect(parseLockfile("packages:\n  next@15.3.2:\n    resolution: {}\n", 'pnpm-lock.yaml').next).toBe('15.3.2')
    expect(parseLockfile('next@^15.1.0:\n  version "15.3.2"\n', 'yarn.lock').next).toBe('15.3.2')
  })
})

describe('Java/PHP/Ruby manifests', () => {
  it('parses pom.xml with Spring Boot', async () => {
    const { parseManifest } = await import('./scan')
    const scan = parseManifest(`<project><artifactId>shop</artifactId><properties><java.version>21</java.version></properties><dependencies><dependency><groupId>org.springframework.boot</groupId><artifactId>spring-boot-starter-web</artifactId><version>3.3.0</version></dependency></dependencies></project>`)
    expect(scan.ecosystem).toBe('java')
    expect(scan.detected.some(d => d.name === 'Spring Boot' && d.major === '3')).toBe(true)
    expect(scan.commands?.some(c => c.command === 'mvn test')).toBe(true)
  })
  it('parses composer.json Laravel', async () => {
    const { parseManifest } = await import('./scan')
    const scan = parseManifest(JSON.stringify({ name: 'acme/shop', require: { php: '^8.2', 'laravel/framework': '^11.0' }, 'require-dev': { 'phpunit/phpunit': '^11.0' } }))
    expect(scan.ecosystem).toBe('php')
    expect(scan.detected.some(d => d.name === 'Laravel')).toBe(true)
    expect(scan.commands?.some(c => c.command === 'vendor/bin/phpunit')).toBe(true)
  })
  it('parses Gemfile Rails', async () => {
    const { parseManifest } = await import('./scan')
    const scan = parseManifest("source 'https://rubygems.org'\nruby '3.3.0'\ngem 'rails', '~> 7.1'\ngem 'rspec-rails'\n")
    expect(scan.ecosystem).toBe('ruby')
    expect(scan.detected.some(d => d.name === 'Rails' && d.major === '7')).toBe(true)
    expect(scan.commands?.some(c => c.command === 'bundle exec rspec')).toBe(true)
  })
})

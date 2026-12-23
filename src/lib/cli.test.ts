import { describe, it, expect, beforeEach } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const CLI = resolve(process.cwd(), 'scripts/context-kit.mjs')

function run(dir: string, ...args: string[]): { code: number; out: string } {
  try {
    const out = execFileSync('node', [CLI, ...args, '--dir', dir], { encoding: 'utf8' })
    return { code: 0, out }
  } catch (err) {
    const e = err as { status?: number; stdout?: string; stderr?: string }
    return { code: e.status ?? 1, out: `${e.stdout ?? ''}${e.stderr ?? ''}` }
  }
}

describe('context-kit CLI', () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'ck-cli-'))
    writeFileSync(join(dir, 'package.json'), JSON.stringify({
      name: 'acme',
      scripts: { dev: 'next dev', build: 'next build', test: 'vitest run', lint: 'eslint .' },
      dependencies: { next: '^15.1.0', react: '^19.0.0' },
      devDependencies: { vitest: '^2.0.0' },
      engines: { node: '>=20' },
    }))
  })

  it('scan + doctor + generate + check round-trip', () => {
    expect(run(dir, 'scan').out).toContain('Next.js 15')
    expect(run(dir, 'doctor').out).toContain('Doctor score')
    expect(run(dir, 'generate', '--write').code).toBe(0)
    expect(existsSync(join(dir, 'AGENTS.md'))).toBe(true)
    expect(readFileSync(join(dir, 'AGENTS.md'), 'utf8')).toContain('npm run test')
    expect(run(dir, 'check').code).toBe(0)
    expect(run(dir, 'proof').out).toContain('Agent readiness')
  })

  it('check fails when the stack drifts', () => {
    run(dir, 'generate', '--write')
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { dependencies: Record<string, string> }
    pkg.dependencies.next = '^16.0.0'
    writeFileSync(join(dir, 'package.json'), JSON.stringify(pkg))
    const result = run(dir, 'check')
    expect(result.code).toBe(1)
    expect(result.out).toContain('drifted')
    expect(result.out).toContain('^16.0.0')
  })

  it('works for Python repos too', () => {
    const pyDir = mkdtempSync(join(tmpdir(), 'ck-cli-py-'))
    writeFileSync(join(pyDir, 'pyproject.toml'), [
      '[project]', 'name = "acme-api"', 'requires-python = ">=3.12"',
      'dependencies = ["fastapi>=0.110", "pytest>=8.0", "ruff>=0.4"]', '', '[tool.uv]', '',
    ].join('\n'))
    expect(run(pyDir, 'scan').out).toContain('FastAPI')
    expect(run(pyDir, 'generate', '--write').code).toBe(0)
    expect(run(pyDir, 'check').code).toBe(0)
  })
})

import { describe, expect, it } from 'vitest'
import { parsePackageJson } from './scan'
import { applyFixes, diffLines } from './fixit'

const scan = parsePackageJson(JSON.stringify({
  name: 'app',
  scripts: { dev: 'next dev', build: 'next build', 'test:unit': 'vitest run', lint: 'eslint .' },
  dependencies: { next: '^15.1.0', react: '^19.0.0' },
  engines: { node: '>=22' },
}))

describe('applyFixes', () => {
  it('fixes stale version and stale command with one replacement', () => {
    const ctx = '# App\nNext.js 14 app. Run `npm test` before pushing.'
    const r = applyFixes(scan, ctx)
    expect(r.changed).toBe(true)
    expect(r.fixed).toContain('Next.js 15')
    expect(r.fixed).toContain('npm run test:unit')
    expect(r.edits.map(e => e.kind)).toEqual(['stale-version', 'stale-command'])
  })

  it('skips ambiguous stale commands instead of guessing', () => {
    const r = applyFixes(scan, 'Run `npm run verify-all` first.')
    expect(r.fixed).toContain('verify-all')
    expect(r.skipped.length).toBe(1)
  })

  it('redacts secrets and adds commands block when missing', () => {
    const r = applyFixes(scan, '# App\napi_key = "sk-live-1234567890"')
    expect(r.fixed).toContain('<redacted')
    expect(r.fixed).not.toContain('sk-live')
    expect(r.fixed).toContain('## Verified commands')
    expect(r.fixed).toContain('npm run test:unit')
  })

  it('leaves a clean context untouched', () => {
    const ctx = '# App\nNext.js 15. Run `npm run test:unit`.'
    const r = applyFixes(scan, ctx)
    expect(r.changed).toBe(false)
    expect(r.edits).toEqual([])
  })
})

describe('diffLines', () => {
  it('marks adds and dels with context', () => {
    const d = diffLines('a\nb\nc', 'a\nB\nc')
    expect(d).toEqual([
      { type: 'same', text: 'a' },
      { type: 'del', text: 'b' },
      { type: 'add', text: 'B' },
      { type: 'same', text: 'c' },
    ])
  })
})

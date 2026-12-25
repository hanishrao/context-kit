import { describe, expect, it, vi } from 'vitest'
import { parseRepoRef, fetchRepo } from './github'

describe('parseRepoRef', () => {
  it('parses URLs and short forms', () => {
    expect(parseRepoRef('https://github.com/hanishrao/context-kit')).toEqual({ owner: 'hanishrao', repo: 'context-kit' })
    expect(parseRepoRef('github.com/vercel/next.js/tree/canary')).toEqual({ owner: 'vercel', repo: 'next.js' })
    expect(parseRepoRef('hanishrao/context-kit')).toEqual({ owner: 'hanishrao', repo: 'context-kit' })
    expect(parseRepoRef('not a repo')).toBeNull()
  })
})

describe('fetchRepo', () => {
  it('fetches manifest + context from default branch', async () => {
    const fetchFn = vi.fn(async (url: string): Promise<unknown> => {
      if (url.includes('api.github.com')) return { ok: true, status: 200, json: async () => ({ default_branch: 'main' }), text: async () => '' }
      if (url.endsWith('/package.json')) return { ok: true, status: 200, text: async () => '{"name":"app"}' }
      if (url.endsWith('/AGENTS.md')) return { ok: true, status: 200, text: async () => '# guide' }
      return { ok: false, status: 404, text: async () => '' }
    }) as unknown as typeof fetch
    const r = await fetchRepo({ owner: 'o', repo: 'r' }, fetchFn)
    expect(r.manifestFile).toBe('package.json')
    expect(r.contextFile).toBe('AGENTS.md')
    expect(r.contextText).toBe('# guide')
  })

  it('throws a helpful error for missing repos', async () => {
    const fetchFn = vi.fn(async (): Promise<unknown> => ({ ok: false, status: 404, text: async () => '' })) as unknown as typeof fetch
    await expect(fetchRepo({ owner: 'o', repo: 'nope' }, fetchFn)).rejects.toThrow(/not found/)
  })
})

import { manifestPathsFromTree } from './github'

describe('manifestPathsFromTree (monorepo)', () => {
  it('finds subfolder manifests, skips junk, root first', () => {
    const paths = manifestPathsFromTree([
      'apps/web/package.json',
      'package.json',
      'node_modules/x/package.json',
      'packages/api/pyproject.toml',
      'apps/web/node_modules/y/package.json',
      'a/b/c/d/package.json',
      'README.md',
    ])
    expect(paths).toEqual(['package.json', 'apps/web/package.json', 'packages/api/pyproject.toml'])
  })
})

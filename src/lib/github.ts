/**
 * One-click GitHub scan: paste a repo URL, we fetch its manifest and
 * existing agent context from raw.githubusercontent.com (public repos,
 * browser-side, nothing stored). Shareable via ?repo=owner/name.
 */

export interface RepoRef {
  owner: string
  repo: string
}

export interface FetchedRepo {
  ref: RepoRef
  /** Subfolder the manifest lives in ('' for repo root) — monorepo support */
  path: string
  manifestFile: string
  manifestText: string
  contextFile: string | null
  contextText: string
  /** Other manifest paths found in the repo (monorepo packages) */
  candidates: string[]
  lockfileFile: string | null
  lockfileText: string
  structure: string[]
}

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'vendor', '.next', 'target', '__pycache__'])

/** Manifest paths in a git tree, root first, depth <= 3, junk dirs skipped. */
export function manifestPathsFromTree(paths: string[]): string[] {
  const found = paths.filter(path => {
    const parts = path.split('/')
    if (parts.length > 4) return false
    if (parts.slice(0, -1).some(part => SKIP_DIRS.has(part))) return false
    return MANIFESTS.includes(parts[parts.length - 1] ?? '')
  })
  return found.sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b))
}

const MANIFESTS = ['package.json', 'composer.json', 'pyproject.toml', 'requirements.txt', 'go.mod', 'Cargo.toml', 'pom.xml', 'build.gradle', 'Gemfile']
const CONTEXT_FILES = ['AGENTS.md', 'CLAUDE.md']

export function parseRepoRef(input: string): RepoRef | null {
  const text = input.trim().replace(/\.git$/, '').replace(/\/$/, '')
  const urlMatch = text.match(/github\.com[/:]([\w.-]+)\/([\w.-]+)/i)
  if (urlMatch?.[1] && urlMatch[2]) return { owner: urlMatch[1], repo: urlMatch[2] }
  const shortMatch = text.match(/^([\w.-]+)\/([\w.-]+)$/)
  if (shortMatch?.[1] && shortMatch[2]) return { owner: shortMatch[1], repo: shortMatch[2] }
  return null
}

type FetchFn = typeof fetch

async function fetchText(fetchFn: FetchFn, url: string): Promise<string | null> {
  try {
    const res = await fetchFn(url)
    if (!res.ok) return null
    return await res.text()
  } catch {
    return null
  }
}

export async function fetchRepo(
  ref: RepoRef,
  fetchFn: FetchFn = fetch,
  subpath = '',
): Promise<FetchedRepo> {
  // Resolve default branch; fall back to main/master guesses if API limited.
  let branches = ['main', 'master']
  try {
    const res = await fetchFn(`https://api.github.com/repos/${ref.owner}/${ref.repo}`)
    if (res.ok) {
      const data = (await res.json()) as { default_branch?: string }
      if (data.default_branch) branches = [data.default_branch, ...branches.filter(b => b !== data.default_branch)]
    } else if (res.status === 404) {
      throw new Error(`Repo ${ref.owner}/${ref.repo} not found — private repos need the paste flow below.`)
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('not found')) throw err
    // Network/API hiccup: try raw guesses below.
  }

  const tryPath = async (branch: string, dir: string): Promise<FetchedRepo | null> => {
    const base = `https://raw.githubusercontent.com/${ref.owner}/${ref.repo}/${branch}${dir ? `/${dir}` : ''}`
    for (const manifestFile of MANIFESTS) {
      const manifestText = await fetchText(fetchFn, `${base}/${manifestFile}`)
      if (manifestText === null) continue
      let contextFile: string | null = null
      let contextText = ''
      for (const candidate of CONTEXT_FILES) {
        const text = await fetchText(fetchFn, `${base}/${candidate}`)
        if (text !== null) {
          contextFile = candidate
          contextText = text
          break
        }
      }
      let lockfileFile: string | null = null
      let lockfileText = ''
      if (manifestFile === 'package.json') {
        for (const candidate of ['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock']) {
          const text = await fetchText(fetchFn, `${base}/${candidate}`)
          if (text !== null && text.length < 3_000_000) {
            lockfileFile = candidate
            lockfileText = text
            break
          }
        }
      }
      return { ref, path: dir, manifestFile, manifestText, contextFile, contextText, candidates: [], lockfileFile, lockfileText, structure: [] }
    }
    return null
  }

  for (const branch of branches) {
    const direct = await tryPath(branch, subpath)
    if (direct) {
      // Discover sibling packages for the picker (best effort).
      try {
        const res = await fetchFn(
          `https://api.github.com/repos/${ref.owner}/${ref.repo}/git/trees/${branch}?recursive=1`,
        )
        if (res.ok) {
          const data = (await res.json()) as { tree?: { path: string; type: string }[] }
          const all = manifestPathsFromTree((data.tree ?? []).filter(t => t.type === 'blob').map(t => t.path))
          const dirs = new Set<string>()
          for (const t of data.tree ?? []) {
            const parts = t.path.split('/')
            if (parts.length > 1 && !SKIP_DIRS.has(parts[0] ?? '') && !(parts[0] ?? '').startsWith('.')) {
              dirs.add(`${parts[0]}/`)
              if (parts.length > 2 && !SKIP_DIRS.has(parts[1] ?? '')) dirs.add(`${parts[0]}/${parts[1]}/`)
            }
          }
          direct.structure = [...dirs].sort().slice(0, 30)
          direct.candidates = all.filter(
            p => p !== (direct.path ? `${direct.path}/${direct.manifestFile}` : direct.manifestFile),
          )
        }
      } catch {
        // Picker is optional; scan already succeeded.
      }
      return direct
    }
    if (subpath) break
    // Monorepo: no root manifest — find packages via the git tree.
    try {
      const res = await fetchFn(
        `https://api.github.com/repos/${ref.owner}/${ref.repo}/git/trees/${branch}?recursive=1`,
      )
      if (!res.ok) continue
      const data = (await res.json()) as { tree?: { path: string; type: string }[] }
      const paths = manifestPathsFromTree((data.tree ?? []).filter(t => t.type === 'blob').map(t => t.path))
      for (const manifestPath of paths) {
        const dir = manifestPath.split('/').slice(0, -1).join('/')
        const found = await tryPath(branch, dir)
        if (found) {
          found.candidates = paths.filter(p => p !== manifestPath)
          return found
        }
      }
    } catch {
      // fall through to error below
    }
  }
  throw new Error(
    `No manifest (${MANIFESTS.join(', ')}) found in ${ref.owner}/${ref.repo} (searched root + subfolders). Paste the manifest below instead.`,
  )
}

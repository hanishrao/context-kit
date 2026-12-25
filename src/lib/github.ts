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
  manifestFile: string
  manifestText: string
  contextFile: string | null
  contextText: string
}

const MANIFESTS = ['package.json', 'pyproject.toml', 'requirements.txt', 'go.mod', 'Cargo.toml']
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

  for (const branch of branches) {
    const base = `https://raw.githubusercontent.com/${ref.owner}/${ref.repo}/${branch}`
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
      return { ref, manifestFile, manifestText, contextFile, contextText }
    }
  }
  throw new Error(
    `No manifest (${MANIFESTS.join(', ')}) found at the root of ${ref.owner}/${ref.repo}. Monorepos/subfolders: paste the manifest below instead.`,
  )
}

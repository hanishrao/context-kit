#!/usr/bin/env node
// context-kit CLI — zero dependencies, Node >= 18.
//
//   node scripts/context-kit.mjs scan      [--dir path] [--json]
//   node scripts/context-kit.mjs doctor    [--dir path] [--json] [--fix [--write]] [--badge [--write]] [--package path]
//   node scripts/context-kit.mjs generate  [--dir path] [--write]
//   node scripts/context-kit.mjs check     [--dir path]   (drift check, CI)
//   node scripts/context-kit.mjs proof     [--dir path]
//
// Commands are derived only from tools declared in the repo manifest
// (package.json / pyproject.toml / requirements.txt / go.mod / Cargo.toml).
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'

const MANIFESTS = ['package.json', 'composer.json', 'pyproject.toml', 'requirements.txt', 'go.mod', 'Cargo.toml', 'pom.xml', 'build.gradle', 'Gemfile']
const majorOf = r => (String(r).match(/(\d+)/) || [])[1] || ''

const JS_MAP = {
  next: ['nextjs', 'Next.js'], react: ['react', 'React'], vue: ['vue', 'Vue'],
  tailwindcss: ['tailwind', 'Tailwind CSS'], express: ['express', 'Express'],
  '@prisma/client': ['prisma', 'Prisma'], prisma: ['prisma', 'Prisma'],
  'drizzle-orm': ['drizzle', 'Drizzle'], '@supabase/supabase-js': ['supabase', 'Supabase'],
  zod: ['zod', 'Zod'], vitest: ['vitest', 'Vitest'], '@playwright/test': ['playwright', 'Playwright'],
  zustand: ['zustand', 'Zustand'], redis: ['redis', 'Redis'], ioredis: ['redis', 'Redis'],
  openai: ['openai', 'OpenAI'], '@anthropic-ai/sdk': ['anthropic', 'Anthropic'],
  'next-auth': ['authjs', 'Auth.js'], '@trpc/server': ['trpc', 'tRPC'],
  mongoose: ['mongodb', 'MongoDB'], pg: ['postgresql', 'PostgreSQL'],
}
const PY_MAP = {
  fastapi: ['fastapi', 'FastAPI'], django: ['django', 'Django'], flask: ['flask', 'Flask'],
  sqlalchemy: ['sqlalchemy', 'SQLAlchemy'], pytest: ['pytest', 'pytest'], ruff: ['ruff', 'Ruff'],
  mypy: ['mypy', 'mypy'], pydantic: ['pydantic', 'Pydantic'], celery: ['celery', 'Celery'],
  redis: ['redis', 'Redis'], uvicorn: ['uvicorn', 'Uvicorn'],
}
const GO_MAP = {
  'github.com/gin-gonic/gin': ['gin', 'Gin'], 'github.com/labstack/echo': ['echo', 'Echo'],
  'github.com/gofiber/fiber': ['fiber', 'Fiber'], 'gorm.io/gorm': ['gorm', 'GORM'],
}
const RUST_MAP = {
  axum: ['axum', 'Axum'], 'actix-web': ['actix-web', 'Actix Web'], rocket: ['rocket', 'Rocket'],
  tokio: ['tokio', 'Tokio'], serde: ['serde', 'Serde'], sqlx: ['sqlx', 'SQLx'], diesel: ['diesel', 'Diesel'],
}

const JAVA_MAP = { 'spring-boot-starter-web': ['spring-boot', 'Spring Boot'], 'spring-boot-starter': ['spring-boot', 'Spring Boot'], 'quarkus-resteasy': ['quarkus', 'Quarkus'], 'hibernate-core': ['hibernate', 'Hibernate'], 'junit-jupiter': ['junit', 'JUnit'], postgresql: ['postgresql', 'PostgreSQL'] }
const PHP_MAP = { 'laravel/framework': ['laravel', 'Laravel'], 'symfony/framework-bundle': ['symfony', 'Symfony'], 'phpunit/phpunit': ['phpunit', 'PHPUnit'], 'guzzlehttp/guzzle': ['guzzle', 'Guzzle'] }
const RUBY_MAP = { rails: ['rails', 'Rails'], sinatra: ['sinatra', 'Sinatra'], rspec: ['rspec', 'RSpec'], 'rspec-rails': ['rspec', 'RSpec'], pg: ['postgresql', 'PostgreSQL'], redis: ['redis', 'Redis'], sidekiq: ['sidekiq', 'Sidekiq'] }

function detect(deps, map) {
  const out = new Map()
  for (const [dep, range] of Object.entries(deps)) {
    const hit = map[dep] || map[dep.toLowerCase()]
    if (hit && !out.has(hit[0])) {
      out.set(hit[0], { tool: hit[0], name: hit[1], via: dep, range, major: majorOf(range) })
    }
  }
  return [...out.values()]
}

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'vendor', '.next', 'target', '__pycache__', 'coverage'])

/** All package dirs (manifest at root or subfolders, depth <= 3) — monorepos. */
function findPackages(root) {
  const out = []
  const walk = (dir, depth) => {
    const manifest = MANIFESTS.find(f => existsSync(join(dir, f)))
    if (manifest) out.push({ dir, manifest })
    if (depth >= 3) return
    let entries = []
    try { entries = readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const e of entries) {
      if (e.isDirectory() && !SKIP_DIRS.has(e.name) && !e.name.startsWith('.')) walk(join(dir, e.name), depth + 1)
    }
  }
  walk(root, 0)
  return out.sort((a, b) => a.dir.length - b.dir.length || a.dir.localeCompare(b.dir))
}

/** Exact installed versions from a lockfile (package-lock/pnpm/yarn). */
function lockfileVersions(dir) {
  const exact = {}
  try {
    if (existsSync(join(dir, 'package-lock.json'))) {
      const lock = JSON.parse(readFileSync(join(dir, 'package-lock.json'), 'utf8'))
      for (const [path, info] of Object.entries(lock.packages || {})) {
        const m = path.match(/node_modules\/(.+)$/)
        if (m && info?.version && !exact[m[1]]) exact[m[1]] = info.version
      }
      for (const [name, info] of Object.entries(lock.dependencies || {})) {
        if (info?.version && !exact[name]) exact[name] = info.version
      }
      return { file: 'package-lock.json', exact }
    }
    if (existsSync(join(dir, 'pnpm-lock.yaml'))) {
      const text = readFileSync(join(dir, 'pnpm-lock.yaml'), 'utf8')
      for (const m of text.matchAll(/^\s{2}(@?[\w./-]+)@(\d+\.\d+\.\d+[^:\s]*):/gm)) {
        if (!exact[m[1]]) exact[m[1]] = m[2]
      }
      return { file: 'pnpm-lock.yaml', exact }
    }
    if (existsSync(join(dir, 'yarn.lock'))) {
      const text = readFileSync(join(dir, 'yarn.lock'), 'utf8')
      for (const block of text.split(/\n\n/)) {
        const name = (block.match(/^"?(@?[\w./-]+)@/) || [])[1]
        const version = (block.match(/^\s+version[: ]+"?([\d][^"\s]*)/m) || [])[1]
        if (name && version && !exact[name]) exact[name] = version
      }
      return { file: 'yarn.lock', exact }
    }
  } catch { /* unreadable lockfile: fall back to ranges */ }
  return null
}

/** Top-level folder map, depth 2, junk/hidden dirs skipped, capped. */
function folderStructure(dir) {
  const out = []
  const walk = (d, prefix, depth) => {
    let entries = []
    try { entries = readdirSync(d, { withFileTypes: true }) } catch { return }
    for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (!e.isDirectory() || SKIP_DIRS.has(e.name) || e.name.startsWith('.')) continue
      out.push(`${prefix}${e.name}/`)
      if (depth < 2 && out.length < 30) walk(join(d, e.name), `${prefix}${e.name}/`, depth + 1)
      if (out.length >= 30) return
    }
  }
  walk(dir, '', 1)
  return out.slice(0, 30)
}

function scanDir(dir) {
  const manifestFile = MANIFESTS.find(f => existsSync(join(dir, f)))
  if (!manifestFile) {
    throw new Error(`No manifest found in ${dir} (looked for ${MANIFESTS.join(', ')})`)
  }
  const text = readFileSync(join(dir, manifestFile), 'utf8')
  const base = { manifestFile, scripts: {}, dependencies: {}, detected: [], commands: [], runtime: null, structure: folderStructure(dir) }

  if (manifestFile === 'package.json') {
    const pkg = JSON.parse(text)
    const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) }
    const pm = (pkg.packageManager || 'npm').split('@')[0]
    const run = s => (pm === 'npm' ? `npm run ${s}` : `${pm} ${s}`)
    const commands = [{ label: 'install', command: pm === 'npm' ? 'npm ci' : `${pm} install` }]
    for (const [label, cands] of [['dev', ['dev']], ['build', ['build']], ['test', ['test']], ['lint', ['lint']], ['typecheck', ['typecheck', 'type-check']]]) {
      const found = cands.find(c => c in (pkg.scripts || {}))
      if (found) commands.push({ label, command: run(found) })
    }
    const detected = detect(deps, JS_MAP)
    const lock = lockfileVersions(dir)
    if (lock) for (const d of detected) if (lock.exact[d.via]) { d.exact = lock.exact[d.via]; d.major = majorOf(d.exact) }
    return {
      ...base, ecosystem: 'javascript', project: pkg.name || basename(dir), packageManager: pm,
      runtime: pkg.engines?.node ? `Node ${pkg.engines.node}` : null, lockfile: lock?.file ?? null,
      scripts: pkg.scripts || {}, dependencies: deps, detected, commands,
    }
  }

  if (manifestFile === 'pyproject.toml' || manifestFile === 'requirements.txt') {
    const deps = {}
    if (manifestFile === 'requirements.txt') {
      for (const line of text.split('\n')) {
        const m = line.trim().match(/^([A-Za-z0-9_.-]+)\s*(?:\[[^\]]*\])?\s*([<>=!~].*)?$/)
        if (m && !line.trim().startsWith('#') && !line.trim().startsWith('-')) deps[m[1].toLowerCase()] = (m[2] || '').trim()
      }
    } else {
      for (const m of text.matchAll(/"([A-Za-z0-9_.-]+)(?:\[[^\]]*\])?\s*([<>=!~][^"]*)?"/g)) deps[m[1].toLowerCase()] = (m[2] || '').trim()
      delete deps.python
    }
    const pm = text.includes('[tool.uv]') ? 'uv' : text.includes('[tool.poetry]') ? 'poetry' : 'pip'
    const commands = [{ label: 'install', command: pm === 'uv' ? 'uv sync' : pm === 'poetry' ? 'poetry install' : manifestFile === 'requirements.txt' ? 'pip install -r requirements.txt' : 'pip install -e .' }]
    if ('pytest' in deps) commands.push({ label: 'test', command: 'pytest' })
    if ('ruff' in deps) commands.push({ label: 'lint', command: 'ruff check .' }, { label: 'format', command: 'ruff format --check .' })
    if ('mypy' in deps) commands.push({ label: 'typecheck', command: 'mypy .' })
    const name = (text.match(/\[project\][\s\S]*?^name\s*=\s*"([^"]+)"/m) || [])[1]
    const py = (text.match(/requires-python\s*=\s*"([^"]+)"/) || [])[1]
    return {
      ...base, ecosystem: 'python', project: name || basename(dir), packageManager: pm,
      runtime: py ? `Python ${py}` : null, dependencies: deps, detected: detect(deps, PY_MAP), commands,
    }
  }

  if (manifestFile === 'go.mod') {
    const deps = {}
    for (const m of text.matchAll(/^\s*([\w.-]+\.[\w./-]+)\s+(v[\w.-]+)/gm)) deps[m[1]] = m[2]
    const goVersion = (text.match(/^go\s+(\d+\.\d+)/m) || [])[1]
    const moduleName = (text.match(/^module\s+(\S+)/m) || [])[1] || basename(dir)
    return {
      ...base, ecosystem: 'go', project: moduleName.split('/').pop(), packageManager: 'go modules',
      runtime: goVersion ? `Go ${goVersion}` : null, dependencies: deps,
      detected: [{ tool: 'go', name: 'Go', via: 'go.mod', range: goVersion ? `go ${goVersion}` : '', major: (goVersion || '').split('.')[0] || '' }, ...detect(deps, GO_MAP)],
      commands: [
        { label: 'install', command: 'go mod download' }, { label: 'build', command: 'go build ./...' },
        { label: 'test', command: 'go test ./...' }, { label: 'lint', command: 'go vet ./...' },
        { label: 'format', command: 'gofmt -l .' },
      ],
    }
  }

  if (manifestFile === 'pom.xml' || manifestFile === 'build.gradle') {
    const isGradle = manifestFile === 'build.gradle'
    const deps = {}
    if (isGradle) { for (const m of text.matchAll(/['"]([\w.-]+):([\w.-]+):([\w.+\-]+)['"]/g)) deps[m[2]] = m[3] }
    else { for (const m of text.matchAll(/<dependency>[\s\S]*?<artifactId>([^<]+)<\/artifactId>[\s\S]*?(?:<version>([^<]+)<\/version>)?[\s\S]*?<\/dependency>/g)) deps[m[1].trim()] = (m[2] || '').trim() }
    const javaVersion = (text.match(/<java\.version>([^<]+)</) || text.match(/sourceCompatibility[^\d]*(\d+)/) || [])[1]
    return { ...base, ecosystem: 'java', project: (text.match(/<artifactId>([^<]+)</) || [])[1]?.trim() || basename(dir), packageManager: isGradle ? 'gradle' : 'maven', runtime: javaVersion ? `Java ${javaVersion}` : null, dependencies: deps, detected: [{ tool: 'java', name: 'Java', via: manifestFile, range: javaVersion || '', major: majorOf(javaVersion || '') }, ...detect(deps, JAVA_MAP)], commands: isGradle ? [{ label: 'install', command: './gradlew dependencies' }, { label: 'build', command: './gradlew build' }, { label: 'test', command: './gradlew test' }] : [{ label: 'install', command: 'mvn dependency:resolve' }, { label: 'build', command: 'mvn package -DskipTests' }, { label: 'test', command: 'mvn test' }] }
  }
  if (manifestFile === 'composer.json') {
    const pkg = JSON.parse(text)
    const deps = { ...(pkg.require || {}), ...(pkg['require-dev'] || {}) }
    const phpVersion = deps.php; delete deps.php
    const commands = [{ label: 'install', command: 'composer install' }]
    if ('phpunit/phpunit' in deps) commands.push({ label: 'test', command: 'vendor/bin/phpunit' })
    if ('laravel/framework' in deps) commands.push({ label: 'dev', command: 'php artisan serve' })
    return { ...base, ecosystem: 'php', project: (pkg.name || basename(dir)).split('/').pop(), packageManager: 'composer', runtime: phpVersion ? `PHP ${phpVersion}` : null, scripts: pkg.scripts || {}, dependencies: deps, detected: [{ tool: 'php', name: 'PHP', via: 'composer.json', range: phpVersion || '', major: majorOf(phpVersion || '') }, ...detect(deps, PHP_MAP)], commands }
  }
  if (manifestFile === 'Gemfile') {
    const deps = {}
    for (const m of text.matchAll(/^\s*gem\s+['"]([\w-]+)['"](?:\s*,\s*['"]([^'"]+)['"])?/gm)) deps[m[1]] = m[2] || ''
    const rubyVersion = (text.match(/^ruby\s+['"]([^'"]+)['"]/m) || [])[1]
    const commands = [{ label: 'install', command: 'bundle install' }]
    if ('rspec' in deps || 'rspec-rails' in deps) commands.push({ label: 'test', command: 'bundle exec rspec' })
    else if ('rails' in deps) commands.push({ label: 'test', command: 'bin/rails test' })
    if ('rubocop' in deps) commands.push({ label: 'lint', command: 'bundle exec rubocop' })
    if ('rails' in deps) commands.push({ label: 'dev', command: 'bin/rails server' })
    return { ...base, ecosystem: 'ruby', project: basename(dir), packageManager: 'bundler', runtime: rubyVersion ? `Ruby ${rubyVersion}` : null, dependencies: deps, detected: [{ tool: 'ruby', name: 'Ruby', via: 'Gemfile', range: rubyVersion || '', major: majorOf(rubyVersion || '') }, ...detect(deps, RUBY_MAP)], commands }
  }

  // Cargo.toml
  const deps = {}
  for (const section of [text.match(/\[dependencies\]([\s\S]*?)(?:\n\[|$)/)?.[1] || '', text.match(/\[dev-dependencies\]([\s\S]*?)(?:\n\[|$)/)?.[1] || '']) {
    for (const m of section.matchAll(/^([A-Za-z0-9_-]+)\s*=\s*(?:"([^"]+)"|\{[^}]*version\s*=\s*"([^"]+)")/gm)) {
      deps[m[1].toLowerCase()] = m[2] || m[3] || ''
    }
  }
  const edition = (text.match(/^edition\s*=\s*"(\d+)"/m) || [])[1]
  const name = (text.match(/\[package\][\s\S]*?^name\s*=\s*"([^"]+)"/m) || [])[1]
  return {
    ...base, ecosystem: 'rust', project: name || basename(dir), packageManager: 'cargo',
    runtime: edition ? `Rust edition ${edition}` : null, dependencies: deps,
    detected: [{ tool: 'rust', name: 'Rust', via: 'Cargo.toml', range: edition ? `edition ${edition}` : '', major: '' }, ...detect(deps, RUST_MAP)],
    commands: [
      { label: 'install', command: 'cargo fetch' }, { label: 'build', command: 'cargo build' },
      { label: 'test', command: 'cargo test' }, { label: 'lint', command: 'cargo clippy -- -D warnings' },
      { label: 'format', command: 'cargo fmt --check' },
    ],
  }
}

function doctor(scan, existingContext) {
  const findings = []
  const labels = new Set(scan.commands.map(c => c.label))
  const add = (severity, title, detail, fix, scoreExempt) => findings.push({ severity, title, detail, fix, scoreExempt })
  if (!labels.has('test')) add('critical', 'No test command', `${scan.manifestFile} declares no test command; an agent cannot verify its changes.`, 'Add a test runner before trusting agent edits.')
  if (scan.scripts.test && /no test specified/i.test(scan.scripts.test)) add('critical', 'Test script is a placeholder', scan.scripts.test, 'Replace with a real test runner.')
  if (!labels.has('lint')) add('warning', 'No lint command', 'Style/correctness issues from agents will slip through.', 'Add a linter.')
  if (scan.ecosystem !== 'python' && !labels.has('build')) add('warning', 'No build command', 'An agent cannot confirm the app compiles.', 'Add a build command.')
  if (!scan.runtime) add('info', 'Runtime version not pinned', `No runtime version in ${scan.manifestFile}.`, 'Pin the runtime version.')
  const ctx = (existingContext || '').trim()
  if (ctx) {
    if (ctx.split('\n').length > 200 || ctx.length > 8000) add('warning', 'Existing context is bloated', `${ctx.split('\n').length} lines.`, 'Cut to under ~150 lines.')
    const tokens = Math.ceil(ctx.length / 4)
    add(tokens > 3000 ? 'warning' : 'info', `Context costs ~${tokens.toLocaleString('en-US')} tokens per session`, `${ctx.split('\n').length} lines re-sent every session.`, tokens > 3000 ? 'Cut rules the model would guess.' : 'Healthy size.', tokens <= 3000)
    if (scan.ecosystem === 'javascript') {
      const pms = ['npm', 'pnpm', 'yarn', 'bun'].filter(pm => new RegExp(`\\b${pm}\\s+(install|ci|add|run|test)\\b`).test(ctx) || new RegExp(`use ${pm}\\b`, 'i').test(ctx))
      if (pms.length > 1) add('warning', `Conflicting package managers in context: ${pms.join(' + ')}`, 'Mixed managers corrupt lockfiles.', scan.packageManager ? `Keep only ${scan.packageManager}.` : 'Pick one manager.')
    }
    const seenLines = new Map()
    for (const raw of ctx.split('\n')) { const line = raw.trim().replace(/^[-*#>]\s*/, '').toLowerCase(); if (line.length >= 30) seenLines.set(line, (seenLines.get(line) ?? 0) + 1) }
    const dupes = [...seenLines.entries()].filter(([, n]) => n > 1)
    if (dupes.length) add('info', `${dupes.length} duplicated rule(s) in context`, `"${(dupes[0]?.[0] ?? '').slice(0, 80)}…"`, 'Keep one copy of each rule.')
    if (scan.ecosystem === 'javascript') {
      const BUILTIN = new Set(['install','ci','add','remove','update','audit','init','exec','dlx','create','publish','link','outdated','why','info','view','pack','version','help','run','test','start','restart','stop'])
      const mentioned = new Set()
      for (const m of ctx.matchAll(/\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?([A-Za-z0-9][\w:./-]*)/g)) {
        const name = m[1].replace(/[.,;)\]]+$/, '')
        if (!BUILTIN.has(name)) mentioned.add(name)
      }
      for (const m of ctx.matchAll(/\bnpm\s+(test|start)\b/g)) mentioned.add(m[1])
      for (const name of mentioned) {
        if (!(name in scan.scripts)) add('critical', `Stale command in existing context: ${name}`, `Context tells the agent to run "${name}", but package.json has no "${name}" script (renamed or removed?).`, 'Update the context to a script that exists, or regenerate: context-kit generate --write')
      }
    }
    for (const d of scan.detected) {
      if (!d.major) continue
      const m = ctx.match(new RegExp(`${d.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*v?(\\d+)`, 'i'))
      if (m && m[1] !== d.major) add('critical', `Stale ${d.name} version`, `Context says ${d.name} ${m[1]}, ${scan.manifestFile} has ${d.via}@${d.range}.`, 'Regenerate context: context-kit generate --write')
    }
  }
  const score = Math.max(0, 100 - findings.reduce((s, f) => s + (f.scoreExempt ? 0 : f.severity === 'critical' ? 25 : f.severity === 'warning' ? 10 : 3), 0))
  return { findings, score }
}

// Fix-it: deterministic edits only — stale versions, stale scripts with
// exactly one plausible replacement, redacted secrets, missing commands
// block. Ambiguous cases are skipped, never guessed.
function applyFixes(scan, context) {
  let fixed = context
  const edits = []
  const skipped = []
  if (!context.trim()) return { fixed, edits, skipped, changed: false }
  for (const d of scan.detected) {
    if (!d.major) continue
    const re = new RegExp(`(${d.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*v?)(\\d+)`, 'gi')
    let hit = false
    fixed = fixed.replace(re, (whole, prefix, major) => {
      if (major === d.major) return whole
      hit = true
      return `${prefix}${d.major}`
    })
    if (hit) edits.push(`Updated ${d.name} version to ${d.major}`)
  }
  if (scan.ecosystem === 'javascript') {
    const BUILTIN = new Set(['install','ci','add','remove','update','audit','init','exec','dlx','create','publish','link','outdated','why','info','view','pack','version','help','run','test','start','restart','stop'])
    const mentioned = new Set()
    for (const m of fixed.matchAll(/\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?([A-Za-z0-9][\w:./-]*)/g)) {
      const name = m[1].replace(/[.,;)\]]+$/, '')
      if (!BUILTIN.has(name)) mentioned.add(name)
    }
    for (const m of fixed.matchAll(/\bnpm\s+(test|start)\b/g)) mentioned.add(m[1])
    for (const name of mentioned) {
      if (name in scan.scripts) continue
      const candidates = Object.keys(scan.scripts).filter(n => n.startsWith(`${name}:`) || n.startsWith(`${name}-`) || name.startsWith(`${n}:`))
      if (candidates.length !== 1) { skipped.push(`"${name}" has no obvious replacement script — left for you`); continue }
      const runCmd = scan.packageManager === 'npm' ? `npm run ${candidates[0]}` : `${scan.packageManager} ${candidates[0]}`
      fixed = fixed.replace(new RegExp(`\\b(?:npm|pnpm|yarn|bun)\\s+(?:run\\s+)?${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'g'), runCmd)
      edits.push(`Replaced stale "${name}" with "${runCmd}"`)
    }
  }
  const secretRe = /((?:api[_-]?key|secret|password|token)\s*[:=]\s*['"])[^'"]{8,}(['"])/gi
  if (secretRe.test(fixed)) {
    fixed = fixed.replace(secretRe, '$1<redacted — rotate this credential>$2')
    edits.push('Redacted a possible secret (rotate it)')
  }
  if (!/npm|pnpm|yarn|bun|make|cargo|pytest|go test|ruff|mypy/.test(fixed) && scan.commands.length) {
    const block = ['', '## Verified commands', '', '```bash', ...scan.commands.map(c => `${c.command.padEnd(32)}# ${c.label}`), '```', ''].join('\n')
    fixed = `${fixed.replace(/\s*$/, '')}\n${block}`
    edits.push('Added verified commands block from your manifest')
  }
  return { fixed, edits, skipped, changed: fixed !== context }
}

function printDiff(before, after) {
  const a = before.split('\n'); const b = after.split('\n')
  const n = a.length; const m = b.length
  const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0))
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--)
    dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
  const lines = []
  let i = 0; let j = 0
  while (i < n && j < m) {
    if (a[i] === b[j]) { lines.push([' ', a[i]]); i++; j++ }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { lines.push(['-', a[i]]); i++ }
    else { lines.push(['+', b[j]]); j++ }
  }
  while (i < n) lines.push(['-', a[i++]])
  while (j < m) lines.push(['+', b[j++]])
  const keep = new Set()
  lines.forEach(([t], idx) => { if (t !== ' ') for (let k = idx - 2; k <= idx + 2; k++) if (k >= 0 && k < lines.length) keep.add(k) })
  let collapsed = false
  lines.forEach(([t, text], idx) => {
    if (keep.has(idx)) { console.log(`${t} ${text}`); collapsed = false }
    else if (!collapsed) { console.log('  …'); collapsed = true }
  })
}

function badgeSvg(score) {
  const color = score >= 80 ? '#16a34a' : score >= 50 ? '#d97706' : '#dc2626'
  const value = `${score}/100`
  return `<svg xmlns="http://www.w3.org/2000/svg" width="138" height="20" role="img" aria-label="agent context: ${value}">
  <title>agent context: ${value}</title>
  <rect width="86" height="20" fill="#3f3f46"/>
  <rect x="86" width="52" height="20" fill="${color}"/>
  <text x="43" y="14" fill="#fff" font-family="Verdana,Geneva,sans-serif" font-size="11" text-anchor="middle">agent context</text>
  <text x="112" y="14" fill="#fff" font-family="Verdana,Geneva,sans-serif" font-size="11" font-weight="bold" text-anchor="middle">${value}</text>
</svg>
`
}

function generateFiles(scan) {
  const today = new Date().toISOString().split('T')[0]
  const done = scan.commands.filter(c => ['lint', 'typecheck', 'test', 'build'].includes(c.label))
  const agents = `# ${scan.project} — agent guide

Generated by context-kit on ${today} from this repo's \`${scan.manifestFile}\`.
Every command below is derived from that manifest. If one stops being true,
\`context-kit check\` fails — fix this file and \`.context-kit/manifest.json\` together.

## Stack (detected, with versions)

${scan.detected.map(d => `- **${d.name} ${d.exact ?? d.major}** (\`${d.via}@${d.range}\`${d.exact ? `, installed ${d.exact}` : ''})`).join('\n') || '- (no known stack detected)'}
${scan.runtime ? `- Runtime: ${scan.runtime}\n` : ''}- Package manager: ${scan.packageManager}

${scan.structure?.length ? `## Repo map (folders)\n\n\`\`\`text\n${scan.structure.join('\n')}\n\`\`\`\n\n` : ''}## Verified commands

\`\`\`bash
${scan.commands.map(c => c.command.padEnd(32) + `# ${c.label}`).join('\n')}
\`\`\`

## Definition of done

A change is done when ${done.length ? done.map(c => `\`${c.command}\``).join(', ') + ' all pass' : 'the commands above pass'}, and new behaviour has a test.

## Boundaries

- Do not edit lockfiles by hand; regenerate via ${scan.packageManager}.
- Do not commit build output, coverage, or \`.env*\` — reference env var names only.
- Do not add a dependency without saying why; prefer what is already installed.
`
  const manifest = {
    project: scan.project, ecosystem: scan.ecosystem, manifestFile: scan.manifestFile,
    generatedBy: 'context-kit', generatedAt: today, packageManager: scan.packageManager,
    runtime: scan.runtime,
    stack: scan.detected.map(d => ({ tool: d.tool, via: d.via, range: d.range, major: d.major, ...(d.exact ? { exact: d.exact } : {}) })),
    commands: Object.fromEntries(scan.commands.map(c => [c.label, c.command])),
    definitionOfDone: done.map(c => c.command), structure: scan.structure ?? [],
  }
  return { agents, manifest }
}

function checkDrift(dir, scan) {
  const manifestPath = join(dir, '.context-kit', 'manifest.json')
  if (!existsSync(manifestPath)) {
    return { ok: false, problems: ['No .context-kit/manifest.json — run: context-kit generate --write'] }
  }
  const saved = JSON.parse(readFileSync(manifestPath, 'utf8'))
  const problems = []
  const currentByTool = new Map(scan.detected.map(d => [d.tool, d]))
  for (const entry of saved.stack || []) {
    const now = currentByTool.get(entry.tool)
    if (!now) problems.push(`stack entry ${entry.tool} (${entry.via}) is no longer in ${scan.manifestFile}`)
    else if (now.range !== entry.range) problems.push(`${entry.via} changed: context says ${entry.range}, ${scan.manifestFile} has ${now.range}`)
  }
  // Only flag new stack entries when the saved manifest tracks stack at all;
  // a hand-written richer manifest (extra commands, no stack list) is fine.
  if ((saved.stack || []).length > 0) {
    for (const d of scan.detected) {
      if (!saved.stack.some(e => e.tool === d.tool)) problems.push(`new stack entry ${d.name} ${d.major} not in context — regenerate`)
    }
  }
  const currentCommands = Object.fromEntries(scan.commands.map(c => [c.label, c.command]))
  const normalize = c => c.replace(/^(npm|pnpm|yarn|bun) run /, '$1 ')
  for (const [label, command] of Object.entries(saved.commands || {})) {
    // Ignore extra hand-written commands the scanner does not derive.
    if (!(label in currentCommands)) continue
    if (normalize(currentCommands[label]) !== normalize(command)) {
      problems.push(`command "${label}" drifted: context "${command}", now "${currentCommands[label]}"`)
    }
  }
  const agentsPath = join(dir, 'AGENTS.md')
  if (!existsSync(agentsPath)) problems.push('AGENTS.md is missing')
  return { ok: problems.length === 0, problems }
}

function proof(scan, existing, generated) {
  const checks = []
  for (const c of scan.commands.filter(c => ['dev', 'test', 'lint', 'typecheck', 'build'].includes(c.label))) {
    checks.push({ task: `Run the ${c.label} command without guessing`, truth: c.command, before: existing.includes(c.command), after: generated.includes(c.command) })
  }
  for (const d of scan.detected.filter(d => d.major)) {
    const re = new RegExp(`${d.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*v?(\\d+)`, 'i')
    const verdict = t => { const m = t.match(re); return !!m && m[1] === d.major }
    checks.push({ task: `Write ${d.name} ${d.major}-era code`, truth: `${d.name} ${d.major}`, before: verdict(existing), after: verdict(generated) })
  }
  checks.push({ task: 'Know when a change is done', truth: 'definition of done', before: /definition of done|done when/i.test(existing), after: /definition of done/i.test(generated) })
  checks.push({ task: 'Avoid lockfiles/secrets', truth: 'boundaries', before: /do not (edit|commit)|lockfile|\.env/i.test(existing), after: /do not edit lockfiles/i.test(generated) })
  const score = k => (checks.length ? Math.round(checks.filter(c => c[k]).length / checks.length * 100) : 0)
  return { checks, beforeScore: score('before'), afterScore: score('after') }
}

// ─── CLI ─────────────────────────────────────────────────────────────────────
const argv = process.argv.slice(2)
// No subcommand (or flags only) defaults to doctor: `npx ck-doctor`, `npx ck-doctor --fix`
const [command, ...rest] = !argv[0] || argv[0].startsWith('--') ? ['doctor', ...argv] : argv
const flag = name => rest.includes(name)
const dirArg = rest[rest.indexOf('--dir') + 1]
const packageArg = rest[rest.indexOf('--package') + 1]
const baseDir = resolve(flag('--dir') && dirArg ? dirArg : '.')
const dir = flag('--package') && packageArg ? resolve(baseDir, packageArg) : baseDir
const asJson = flag('--json')

try {
  if (command === '--help' || command === '-h' || rest.includes('--help')) {
    console.log('ck-doctor [scan|doctor|generate|check|proof] [--dir path] [--json] [--write] [--fix] [--badge] [--package path]  (no command = doctor)')
    process.exit(0)
  }
  const scan = scanDir(dir)
  const existingPath = ['AGENTS.md', 'CLAUDE.md'].map(f => join(dir, f)).find(p => existsSync(p))
  const existing = existingPath ? readFileSync(existingPath, 'utf8') : ''

  if (command === 'scan') {
    if (asJson) console.log(JSON.stringify(scan, null, 2))
    else {
      console.log(`${scan.project} (${scan.ecosystem}, ${scan.manifestFile})`)
      console.log(`Stack: ${scan.detected.map(d => `${d.name} ${d.exact ?? d.major}`).join(', ') || 'none detected'}${scan.lockfile ? ` (exact via ${scan.lockfile})` : ''}`)
      console.log(`Commands: ${scan.commands.map(c => c.command).join(' · ')}`)
      if (scan.structure?.length) console.log(`Folders: ${scan.structure.slice(0, 12).join(' ')}${scan.structure.length > 12 ? ' …' : ''}`)
      const packages = findPackages(dir)
      if (packages.length > 1) {
        console.log(`Monorepo packages (${packages.length}):`)
        for (const pkg of packages) console.log(`  ${pkg.dir === dir ? '.' : pkg.dir.slice(dir.length + 1)} (${pkg.manifest})`)
      }
    }
  } else if (command === 'doctor' && !flag('--fix') && !flag('--badge') && !flag('--package') && findPackages(dir).length > 1) {
    const packages = findPackages(dir)
    const results = packages.map(pkg => {
      const pkgScan = scanDir(pkg.dir)
      // No root-context inheritance: root commands are root-specific and
      // would false-positive as stale in subpackages (e.g. vscode/).
      const ctxPath = ['AGENTS.md', 'CLAUDE.md'].map(f => join(pkg.dir, f)).find(p => existsSync(p))
      const ctx = ctxPath ? readFileSync(ctxPath, 'utf8') : ''
      const { findings, score } = doctor(pkgScan, ctx)
      return { path: pkg.dir === dir ? '.' : pkg.dir.slice(dir.length + 1), manifest: pkg.manifest, score, findings }
    })
    if (asJson) console.log(JSON.stringify({ packages: results }, null, 2))
    else {
      console.log(`Monorepo: ${results.length} packages`)
      for (const r of results) {
        console.log(`\n${r.path} (${r.manifest}) — Doctor score: ${r.score}/100`)
        for (const f of r.findings) console.log(`  ${f.severity === 'critical' ? '✗' : f.severity === 'warning' ? '⚠' : 'ℹ'} ${f.title}`)
        if (!r.findings.length) console.log('  ✓ No findings.')
      }
      console.log('\nSingle package: doctor --package <path>')
    }
    process.exit(results.some(r => r.findings.some(f => f.severity === 'critical')) ? 1 : 0)
  } else if (command === 'doctor' && flag('--badge')) {
    const { score } = doctor(scan, existing)
    const svg = badgeSvg(score)
    if (flag('--write')) {
      writeFileSync(join(dir, 'context-kit-badge.svg'), svg)
      console.log(`Wrote context-kit-badge.svg (score ${score}/100)`)
    } else {
      console.log(svg)
    }
    console.log(`README markdown: [![Agent context score: ${score}/100](context-kit-badge.svg)](https://ck.collectiveai.tools)`)
    process.exit(0)
  } else if (command === 'doctor' && flag('--fix')) {
    if (!existingPath) { console.error('context-kit: no AGENTS.md/CLAUDE.md to fix — run generate --write first'); process.exit(1) }
    const result = applyFixes(scan, existing)
    if (asJson) console.log(JSON.stringify({ edits: result.edits, skipped: result.skipped, changed: result.changed }, null, 2))
    else {
      for (const e of result.edits) console.log(`✓ ${e}`)
      for (const sk of result.skipped) console.log(`⚠ Skipped: ${sk}`)
      if (result.changed) printDiff(existing, result.fixed)
      else console.log('✓ Nothing to fix deterministically.')
    }
    if (result.changed && flag('--write')) {
      writeFileSync(existingPath, result.fixed)
      console.log(`Applied to ${existingPath.split('/').pop()}`)
    } else if (result.changed) {
      console.log('Preview only — re-run with --fix --write to apply.')
    }
    process.exit(0)
  } else if (command === 'doctor') {
    const { findings, score } = doctor(scan, existing)
    if (flag('--markdown')) {
      const icon = score >= 80 ? '🟢' : score >= 50 ? '🟠' : '🔴'
      console.log(`<!-- context-kit-doctor -->\n### ${icon} Agent context doctor: ${score}/100\n`)
      if (!findings.length) console.log('✓ No findings. AGENTS.md matches the repo.')
      for (const f of findings) console.log(`- ${f.severity === 'critical' ? '✗' : f.severity === 'warning' ? '⚠' : 'ℹ'} **${f.title}** — ${f.detail} _Fix: ${f.fix}_`)
      console.log('\n<sub>[context-kit](https://ck.collectiveai.tools) · deterministic check, no LLM</sub>')
    } else if (asJson) console.log(JSON.stringify({ score, findings }, null, 2))
    else {
      console.log(`Doctor score: ${score}/100`)
      for (const f of findings) console.log(`${f.severity === 'critical' ? '✗' : f.severity === 'warning' ? '⚠' : 'ℹ'} ${f.title} — ${f.detail}\n  Fix: ${f.fix}`)
      if (!findings.length) console.log('✓ No findings.')
    }
    process.exit(findings.some(f => f.severity === 'critical') ? 1 : 0)
  } else if (command === 'generate') {
    const { agents, manifest } = generateFiles(scan)
    if (flag('--write')) {
      mkdirSync(join(dir, '.context-kit'), { recursive: true })
      writeFileSync(join(dir, 'AGENTS.md'), agents)
      writeFileSync(join(dir, '.context-kit', 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
      console.log('Wrote AGENTS.md and .context-kit/manifest.json')
    } else {
      console.log(agents)
      console.log('--- .context-kit/manifest.json ---')
      console.log(JSON.stringify(manifest, null, 2))
      console.log('\nRe-run with --write to save these files.')
    }
  } else if (command === 'check') {
    const { ok, problems } = checkDrift(dir, scan)
    if (asJson) console.log(JSON.stringify({ ok, problems }, null, 2))
    else if (ok) console.log('✓ Agent context is in sync with ' + scan.manifestFile)
    else {
      console.error('✗ Agent context has drifted:')
      for (const p of problems) console.error(`  - ${p}`)
      console.error('Fix: context-kit generate --write, then commit AGENTS.md + .context-kit/manifest.json')
    }
    process.exit(ok ? 0 : 1)
  } else if (command === 'proof') {
    const { agents } = generateFiles(scan)
    const result = proof(scan, existing, agents)
    if (asJson) console.log(JSON.stringify(result, null, 2))
    else {
      console.log(`Agent readiness: ${result.beforeScore}% → ${result.afterScore}% (deterministic check, not an LLM run)`)
      for (const c of result.checks) console.log(`${c.before ? '✅' : '❌'} → ${c.after ? '✅' : '❌'}  ${c.task}  (${c.truth})`)
    }
  } else {
    console.error(`Unknown command: ${command}`)
    process.exit(1)
  }
} catch (err) {
  console.error(`context-kit: ${err.message}`)
  process.exit(1)
}

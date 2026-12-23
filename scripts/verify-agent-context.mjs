#!/usr/bin/env node
/**
 * verify:agent — keep .context-kit/manifest.json honest.
 *
 * Checks, without running the commands themselves:
 *  1. Every `npm run <script>` in manifest.commands exists in package.json.
 *  2. Every path in manifest.entryPoints and manifest.map exists on disk.
 *  3. definitionOfDone only names commands that exist in the manifest.
 *  4. AGENTS.md exists (the human/agent-readable twin of the manifest).
 *
 * Exit 1 with a plain list of problems when the manifest has drifted.
 */
import { readFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const problems = []

const manifest = JSON.parse(readFileSync(join(root, '.context-kit/manifest.json'), 'utf8'))
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const scripts = pkg.scripts ?? {}

for (const [name, command] of Object.entries(manifest.commands ?? {})) {
  const match = command.match(/^npm run ([\w:-]+)$/)
  if (match && !(match[1] in scripts)) {
    problems.push(`commands.${name}: "npm run ${match[1]}" is not a script in package.json`)
  }
  if (command === 'npm test' && !('test' in scripts)) {
    problems.push(`commands.${name}: "npm test" but package.json has no test script`)
  }
}

for (const key of manifest.definitionOfDone ?? []) {
  if (!(key in (manifest.commands ?? {}))) {
    problems.push(`definitionOfDone: "${key}" is not defined in manifest.commands`)
  }
}

const paths = [
  ...Object.values(manifest.entryPoints ?? {}),
  ...Object.keys(manifest.map ?? {}),
]
for (const path of paths) {
  if (!existsSync(join(root, path))) {
    problems.push(`path does not exist: ${path}`)
  }
}

if (!existsSync(join(root, 'AGENTS.md'))) {
  problems.push('AGENTS.md is missing (manifest twin for agents that read markdown)')
}

if (problems.length > 0) {
  console.error('Agent context manifest has drifted:')
  for (const problem of problems) console.error(`  - ${problem}`)
  console.error('Fix .context-kit/manifest.json (and AGENTS.md), then update verifiedAt.')
  process.exit(1)
}

console.log(
  `Agent context OK: ${Object.keys(manifest.commands).length} commands, ` +
    `${paths.length} paths verified (manifest verifiedAt ${manifest.verifiedAt}).`,
)

import { describe, it, expect } from 'vitest'
import { parsePackageJson, runDoctor } from './scan'
import { VETTED_SKILLS, recommendSkills, skillConflicts, generateSkillFiles } from './skills'

const NEXT_SAAS = JSON.stringify({
  name: 'acme',
  packageManager: 'pnpm@9.0.0',
  scripts: { dev: 'next dev', build: 'next build', lint: 'eslint .' },
  dependencies: { next: '^15.1.0', react: '^19.0.0', '@prisma/client': '^6.0.0' },
  devDependencies: { typescript: '^5.7.0' },
})

describe('vetted skills catalog', () => {
  it('every skill declares permissions and bundles no scripts/network', () => {
    for (const s of VETTED_SKILLS) {
      expect(s.permissions.length).toBeGreaterThan(0)
      expect(s.body).not.toMatch(/curl |wget |https?:\/\//)
      expect(s.tokenEstimate).toBeLessThan(600)
    }
  })
})

describe('recommendSkills', () => {
  it('ranks stack-matched skills and boosts doctor gaps', () => {
    const scan = parsePackageJson(NEXT_SAAS) // no test script -> doctor critical
    const recs = recommendSkills(scan, runDoctor(scan))
    const ids = recs.map(r => r.skill.id)
    expect(ids).toContain('migration-safety') // Prisma detected
    expect(ids).toContain('api-security') // Next.js detected
    expect(ids[0]).toBe('test-writer') // doctor boost: no test command
    expect(recs[0]?.why.join(' ')).toMatch(/doctor flagged/)
    expect(recs.length).toBeLessThanOrEqual(5)
  })
})

describe('skillConflicts', () => {
  it('warns on overlapping review skills', () => {
    expect(skillConflicts(['code-review', 'bug-hunt'])).toEqual([['bug-hunt', 'code-review']])
    expect(skillConflicts(['code-review', 'test-writer'])).toEqual([])
  })
})

describe('generateSkillFiles', () => {
  it('emits modern SKILL.md layout customised with scan facts', () => {
    const scan = parsePackageJson(NEXT_SAAS)
    const files = generateSkillFiles(scan, ['migration-safety', 'dependency-upgrade'])
    expect(files.map(f => f.path)).toEqual([
      '.claude/skills/migration-safety/SKILL.md',
      '.claude/skills/dependency-upgrade/SKILL.md',
    ])
    expect(files[0]?.content).toContain('name: migration-safety')
    expect(files[0]?.content).toContain('Prisma 6')
    expect(files[1]?.content).toContain('pnpm')
    expect(files[1]?.content).not.toContain('{{')
  })
})

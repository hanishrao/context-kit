import { describe, expect, it } from 'vitest'
import { badgeSvg, badgeMarkdown, reportCardSvg, shareText, scoreColor } from './badge'

describe('badge', () => {
  it('colors by score band', () => {
    expect(scoreColor(92)).toBe('#16a34a')
    expect(scoreColor(65)).toBe('#d97706')
    expect(scoreColor(25)).toBe('#dc2626')
  })
  it('renders score and links to repo scan', () => {
    expect(badgeSvg(92)).toContain('92/100')
    expect(badgeMarkdown(92, 'hanishrao/context-kit')).toContain('?repo=hanishrao/context-kit')
  })
  it('report card escapes and truncates', () => {
    const svg = reportCardSvg({
      project: 'a<b',
      score: 41,
      findings: [{ severity: 'critical', title: 'Stale Next.js version in existing context with a very long title that keeps going' }],
      stack: ['Next.js 15'],
    })
    expect(svg).toContain('a&lt;b')
    expect(svg).toContain('41')
    expect(svg).not.toContain('keeps going')
  })
  it('share text includes score and link', () => {
    expect(shareText({ project: 'x', score: 41, findings: [], stack: [] })).toContain('41/100')
  })
})

import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import ScanPanel from './ScanPanel'

const PKG = JSON.stringify({
  name: 'acme',
  scripts: { dev: 'next dev', build: 'next build', test: 'vitest run', lint: 'eslint .' },
  dependencies: { next: '^15.1.0', react: '^19.0.0' },
  devDependencies: { vitest: '^2.0.0' },
})

describe('ScanPanel', () => {
  it('scans package.json, shows doctor score, and applies detected stack', () => {
    const onApply = vi.fn()
    render(<ScanPanel onApply={onApply} />)
    fireEvent.change(screen.getByLabelText(/manifest/i), { target: { value: PKG } })
    fireEvent.click(screen.getByRole('button', { name: /scan \+ run doctor/i }))
    expect(screen.getByText(/doctor score/i)).toBeInTheDocument()
    expect(screen.getAllByText(/Next\.js 15/).length).toBeGreaterThan(0)
    expect(screen.getByText(/before \/ after proof/i)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /use detected stack/i }))
    expect(onApply).toHaveBeenCalledTimes(1)
    const [tools, versions, name] = onApply.mock.calls[0] as [{ id: string }[], Record<string, string>, string]
    expect(tools.map(t => t.id)).toContain('nextjs')
    expect(versions.nextjs).toBe('15')
    expect(name).toBe('acme')
  })

  it('shows a helpful error for invalid JSON', () => {
    render(<ScanPanel onApply={vi.fn()} />)
    fireEvent.change(screen.getByLabelText(/manifest/i), { target: { value: 'nope' } })
    fireEvent.click(screen.getByRole('button', { name: /scan \+ run doctor/i }))
    expect(screen.getByRole('alert')).toHaveTextContent(/not valid JSON|recognise/)
  })
})

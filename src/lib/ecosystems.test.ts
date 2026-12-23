import { describe, it, expect } from 'vitest'
import { parseManifest, runDoctor, generateAgentSetup, verifiedCommands } from './scan'
import { compareProof } from './proof'
import { recommendSkills } from './skills'

const PYPROJECT = `
[project]
name = "acme-api"
requires-python = ">=3.12"
dependencies = [
  "fastapi>=0.110",
  "sqlalchemy>=2.0",
  "pydantic>=2.0",
]

[dependency-groups]
dev = ["pytest>=8.0", "ruff>=0.4", "mypy>=1.10"]

[tool.uv]
`

const GO_MOD = `module github.com/acme/api

go 1.22

require (
	github.com/gin-gonic/gin v1.10.0
	gorm.io/gorm v1.25.0
)
`

const CARGO = `
[package]
name = "acme-api"
version = "0.1.0"
edition = "2021"
rust-version = "1.75"

[dependencies]
axum = "0.7"
tokio = { version = "1", features = ["full"] }
serde = { version = "1.0", features = ["derive"] }
sqlx = "0.8"
`

describe('Python scanning', () => {
  it('parses pyproject, detects stack, derives commands from declared tools', () => {
    const scan = parseManifest(PYPROJECT)
    expect(scan.ecosystem).toBe('python')
    expect(scan.projectName).toBe('acme-api')
    expect(scan.packageManager).toBe('uv')
    expect(scan.runtime).toContain('3.12')
    expect(scan.detected.map(d => d.toolId)).toContain('fastapi')
    const cmds = verifiedCommands(scan).map(c => c.command)
    expect(cmds).toContain('uv sync')
    expect(cmds).toContain('pytest')
    expect(cmds).toContain('ruff check .')
    expect(cmds).toContain('mypy .')
  })

  it('doctor flags missing pytest; proof and skills work for Python', () => {
    const scan = parseManifest('fastapi>=0.110\nuvicorn>=0.29\n')
    expect(scan.manifestFile).toBe('requirements.txt')
    const findings = runDoctor(scan)
    expect(findings.some(f => f.title === 'No test command')).toBe(true)
    const recs = recommendSkills(scan, findings)
    expect(recs[0]?.skill.id).toBe('test-writer')
    const generated = generateAgentSetup(scan, [], scan.projectName)[0]!.content
    expect(generated).toContain('FastAPI')
    const proof = compareProof(scan, '', generated)
    expect(proof.afterScore).toBeGreaterThan(proof.beforeScore)
  })
})

describe('Go scanning', () => {
  it('parses go.mod with toolchain commands', () => {
    const scan = parseManifest(GO_MOD)
    expect(scan.ecosystem).toBe('go')
    expect(scan.projectName).toBe('api')
    expect(scan.runtime).toBe('Go 1.22')
    expect(scan.detected.map(d => d.toolId)).toContain('gin')
    expect(verifiedCommands(scan).map(c => c.command)).toContain('go test ./...')
    const generated = generateAgentSetup(scan, [], scan.projectName)
    expect(generated[0]?.content).toContain('Gin 1')
    expect(generated[1]?.content).toContain('"ecosystem": "go"')
  })
})

describe('Rust scanning', () => {
  it('parses Cargo.toml with cargo commands', () => {
    const scan = parseManifest(CARGO)
    expect(scan.ecosystem).toBe('rust')
    expect(scan.projectName).toBe('acme-api')
    expect(scan.detected.map(d => d.toolId)).toContain('axum')
    expect(scan.detected.map(d => d.toolId)).toContain('tokio')
    expect(verifiedCommands(scan).map(c => c.command)).toContain('cargo clippy -- -D warnings')
  })
})

describe('parseManifest', () => {
  it('rejects unrecognised input helpfully', () => {
    expect(() => parseManifest('hello world')).toThrow(/Supported:/)
  })
})

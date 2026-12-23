// Minimal Node built-in shims for CLI tests (avoids adding @types/node
// for three test-only imports; the app itself is browser-only).
declare module 'node:child_process' {
  export function execFileSync(file: string, args: string[], options: { encoding: string }): string
}
declare module 'node:fs' {
  export function mkdtempSync(prefix: string): string
  export function writeFileSync(path: string, data: string): void
  export function readFileSync(path: string, encoding: string): string
  export function existsSync(path: string): boolean
}
declare module 'node:os' {
  export function tmpdir(): string
}
declare module 'node:path' {
  export function join(...parts: string[]): string
  export function resolve(...parts: string[]): string
}
declare const process: { cwd(): string }

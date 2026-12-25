import * as vscode from 'vscode'
import { execFile } from 'node:child_process'

/**
 * Thin, honest wrapper: every command runs the published zero-dependency
 * CLI (npx @raohanish/contextkit) in the workspace root and shows its real
 * output. No duplicated doctor logic to drift.
 */

let output: vscode.OutputChannel
let statusBar: vscode.StatusBarItem

function workspaceRoot(): string | null {
  return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? null
}

function runCli(args: string[]): Promise<{ stdout: string; code: number }> {
  const cwd = workspaceRoot()
  return new Promise(resolve => {
    if (!cwd) {
      resolve({ stdout: 'Open a folder first.', code: 1 })
      return
    }
    execFile(
      'npx',
      ['-y', '@raohanish/contextkit', ...args],
      { cwd, timeout: 120_000 },
      (err, stdout, stderr) => {
        const code = err && typeof (err as { code?: unknown }).code === 'number'
          ? ((err as { code: number }).code)
          : 0
        resolve({ stdout: `${stdout}${stderr ? `\n${stderr}` : ''}`, code })
      },
    )
  })
}

async function showRun(title: string, args: string[]): Promise<void> {
  output.show(true)
  output.appendLine(`\n$ npx @raohanish/contextkit ${args.join(' ')}`)
  const { stdout } = await runCli(args)
  output.appendLine(stdout.trimEnd())
  void vscode.window.showInformationMessage(`context-kit: ${title} done — see Output.`)
}

async function refreshStatusBar(): Promise<void> {
  const { stdout } = await runCli(['doctor', '--json'])
  try {
    const parsed = JSON.parse(stdout) as { score?: number; packages?: { score: number }[] }
    const score = parsed.score ?? (parsed.packages ? Math.min(...parsed.packages.map(p => p.score)) : null)
    if (score === null) return
    statusBar.text = `$(stethoscope) Agent context ${score}/100`
    statusBar.tooltip = 'context-kit doctor score — click for full report'
    statusBar.show()
  } catch {
    statusBar.hide()
  }
}

export function activate(context: vscode.ExtensionContext): void {
  output = vscode.window.createOutputChannel('context-kit')
  statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 90)
  statusBar.command = 'contextKit.doctor'
  context.subscriptions.push(output, statusBar)

  context.subscriptions.push(
    vscode.commands.registerCommand('contextKit.doctor', async () => {
      await showRun('Doctor', ['doctor'])
      await refreshStatusBar()
    }),
    vscode.commands.registerCommand('contextKit.fixPreview', () => showRun('Fix-it preview', ['doctor', '--fix'])),
    vscode.commands.registerCommand('contextKit.fixApply', async () => {
      await showRun('Fix-it apply', ['doctor', '--fix', '--write'])
      await refreshStatusBar()
    }),
    vscode.commands.registerCommand('contextKit.badge', () => showRun('Badge', ['doctor', '--badge', '--write'])),
    vscode.commands.registerCommand('contextKit.generate', () => showRun('Generate', ['generate', '--write'])),
  )

  void refreshStatusBar()
  const watcher = vscode.workspace.createFileSystemWatcher('**/{AGENTS.md,CLAUDE.md,package.json,pyproject.toml,go.mod,Cargo.toml}')
  watcher.onDidChange(() => void refreshStatusBar())
  watcher.onDidCreate(() => void refreshStatusBar())
  context.subscriptions.push(watcher)
}

export function deactivate(): void {
  // VS Code disposes subscriptions.
}

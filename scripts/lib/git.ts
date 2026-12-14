import { execFileSync } from 'node:child_process';

// Runs a program and returns its trimmed output, or null when it fails.
export function run(cwd: string, program: string, ...args: string[]): string | null {
  try {
    return execFileSync(program, args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return null;
  }
}

export function git(cwd: string, ...args: string[]): string | null {
  return run(cwd, 'git', ...args);
}

export function repoRoot(cwd: string): string | null {
  return git(cwd, 'rev-parse', '--show-toplevel');
}

import { execFileSync, spawnSync } from 'node:child_process';
import { dirname } from 'node:path';

// Runs a program and returns its trimmed output, or null when it fails.
export function run(cwd: string, program: string, ...args: string[]): string | null {
  return runRaw(cwd, program, ...args)?.trim() ?? null;
}

// Runs a program and returns its exact output, or null when it fails.
export function runRaw(cwd: string, program: string, ...args: string[]): string | null {
  try {
    return execFileSync(program, args, {
      cwd,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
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

// Runs git and throws with git's own error message when it fails.
export function gitOrThrow(cwd: string, ...args: string[]): string {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed:\n${result.stderr.trim()}`);
  }
  return result.stdout.trim();
}

// The root of the main clone, also when cwd is inside a linked worktree.
export function mainClone(cwd: string): string | null {
  const commonDir = git(cwd, 'rev-parse', '--path-format=absolute', '--git-common-dir');
  return commonDir === null ? null : dirname(commonDir);
}

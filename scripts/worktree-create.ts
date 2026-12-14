// WorktreeCreate hook. It replaces Claude Code's default worktree location.
// In a repo with .shokunin.json, the worktree goes next to the repo, on a new
// branch off the latest origin/<baseBranch>, with the untracked files copied
// and the setup commands run. Elsewhere, it does what Claude Code does by
// default. It prints the worktree path on stdout, and nothing else.

import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { git, gitOrThrow, mainClone } from './lib/git.ts';
import { readHookInput } from './lib/hook-io.ts';
import { loadSettings } from './lib/settings.ts';
import type { Settings } from './lib/settings.ts';

const inputSchema = z.object({ cwd: z.string(), name: z.string().min(1) });

const folderName = (name: string): string => name.replaceAll('/', '+');

function isWorktree(root: string, path: string): boolean {
  return gitOrThrow(root, 'worktree', 'list', '--porcelain')
    .split('\n')
    .includes(`worktree ${path}`);
}

function createForShokunin(root: string, branch: string, settings: Settings): string {
  const path = join(dirname(root), settings.worktreeDir, folderName(branch));
  if (isWorktree(root, path)) {
    return path;
  }
  gitOrThrow(root, 'fetch', '--quiet', 'origin');
  const hasLocal = git(root, 'show-ref', '--verify', '--quiet', `refs/heads/${branch}`) !== null;
  const hasRemote =
    git(root, 'show-ref', '--verify', '--quiet', `refs/remotes/origin/${branch}`) !== null;
  if (hasLocal) {
    gitOrThrow(root, 'worktree', 'add', '--quiet', path, branch);
  } else if (hasRemote) {
    gitOrThrow(
      root,
      'worktree',
      'add',
      '--quiet',
      '--track',
      '-b',
      branch,
      path,
      `origin/${branch}`,
    );
  } else {
    gitOrThrow(
      root,
      'worktree',
      'add',
      '--quiet',
      '--no-track',
      '-b',
      branch,
      path,
      `origin/${settings.baseBranch}`,
    );
  }
  try {
    copyUntracked(root, path, settings.copyFiles);
    runSetup(path, settings.setupCommands);
  } catch (error) {
    // A half-made worktree would be reused next time without its setup.
    git(root, 'worktree', 'remove', '--force', path);
    if (!hasLocal) {
      git(root, 'branch', '-D', branch);
    }
    throw error;
  }
  return path;
}

function copyUntracked(root: string, path: string, files: string[]): void {
  for (const file of files) {
    const source = join(root, file);
    if (!existsSync(source)) {
      process.stderr.write(`shokunin: ${file} does not exist in ${root}, so it was not copied.\n`);
      continue;
    }
    mkdirSync(dirname(join(path, file)), { recursive: true });
    copyFileSync(source, join(path, file));
  }
}

function runSetup(path: string, commands: string[]): void {
  for (const command of commands) {
    // The setup output goes to stderr, because stdout must hold only the path.
    const result = spawnSync('sh', ['-c', command], { cwd: path, stdio: ['ignore', 2, 2] });
    if (result.status !== 0) {
      throw new Error(`Setup command failed with exit code ${result.status}: ${command}`);
    }
  }
}

function createDefault(root: string, name: string): string {
  const path = join(root, '.claude', 'worktrees', folderName(name));
  if (!isWorktree(root, path)) {
    gitOrThrow(root, 'worktree', 'add', '--quiet', '-b', `worktree-${folderName(name)}`, path);
  }
  return path;
}

try {
  const input = readHookInput(inputSchema);
  const root = mainClone(input.cwd);
  if (root === null) {
    throw new Error(`${input.cwd} is not in a git repo.`);
  }
  gitOrThrow(root, 'check-ref-format', '--branch', input.name);
  const settings = loadSettings(root);
  const path =
    settings === null
      ? createDefault(root, input.name)
      : createForShokunin(root, input.name, settings);
  process.stdout.write(`${path}\n`);
} catch (error) {
  process.stderr.write(`shokunin WorktreeCreate: ${(error as Error).message}\n`);
  process.exit(1);
}

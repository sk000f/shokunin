// WorktreeCreate hook. It replaces Claude Code's default worktree location.
// In a repo with .shokunin.json, the worktree goes next to the repo, on a new
// branch off the latest origin/<baseBranch>, with the untracked files copied
// and the setup commands run. Elsewhere, it does what Claude Code does by
// default. It prints the worktree path on stdout, and nothing else.

import { dirname, join } from 'node:path';
import { z } from 'zod';
import { git, gitOrThrow, mainClone } from './lib/git.ts';
import { readHookInput } from './lib/hook-io.ts';
import { loadSettings } from './lib/settings.ts';
import { prepareWorktree } from './lib/worktree-setup.ts';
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
    prepareWorktree(root, path, settings);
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

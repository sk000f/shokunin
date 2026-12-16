// The setup of a new /ship worktree: the .env files that git ignores, copied
// from the main clone, and the dependency install. A marker in the
// worktree's git folder makes it run only once.

import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { git, gitOrThrow } from './git.ts';
import { installCommand } from './repo.ts';

function markerPath(worktree: string): string {
  const gitDir = gitOrThrow(worktree, 'rev-parse', '--path-format=absolute', '--git-dir');
  return join(gitDir, 'shokunin', 'prepared');
}

export function isPrepared(worktree: string): boolean {
  return existsSync(markerPath(worktree));
}

// The .env files of the main clone that git ignores, such as apps/web/.env.local.
function ignoredEnvFiles(mainClone: string): string[] {
  const output = git(
    mainClone,
    'ls-files',
    '--others',
    '--ignored',
    '--exclude-standard',
    '-z',
    '--',
    ':(glob)**/.env',
    ':(glob)**/.env.*',
  );
  return (output ?? '')
    .split('\0')
    .filter((path) => path !== '' && !path.split('/').includes('node_modules'));
}

export function prepareWorktree(mainClone: string, worktree: string): void {
  for (const file of ignoredEnvFiles(mainClone)) {
    const target = join(worktree, file);
    if (!existsSync(target)) {
      mkdirSync(dirname(target), { recursive: true });
      copyFileSync(join(mainClone, file), target);
    }
  }
  const install = installCommand(worktree);
  if (install !== null) {
    const result = spawnSync('sh', ['-c', install], { cwd: worktree, stdio: ['ignore', 2, 2] });
    if (result.status !== 0) {
      throw new Error(`The install failed with exit code ${result.status}: ${install}`);
    }
  }
  const marker = markerPath(worktree);
  mkdirSync(dirname(marker), { recursive: true });
  writeFileSync(marker, `${new Date().toISOString()}\n`);
}

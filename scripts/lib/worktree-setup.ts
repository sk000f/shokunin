// The setup of a new worktree: the files that git does not track, and the
// repo's setup commands. The WorktreeCreate hook and prepare-worktree.ts both
// use it, and a marker in the worktree's git folder makes it run only once.

import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { gitOrThrow } from './git.ts';
import type { Settings } from './settings.ts';

function markerPath(worktree: string): string {
  const gitDir = gitOrThrow(worktree, 'rev-parse', '--path-format=absolute', '--git-dir');
  return join(gitDir, 'shokunin', 'prepared');
}

export function isPrepared(worktree: string): boolean {
  return existsSync(markerPath(worktree));
}

export function prepareWorktree(mainClone: string, worktree: string, settings: Settings): void {
  for (const file of settings.copyFiles) {
    const source = join(mainClone, file);
    if (!existsSync(source)) {
      process.stderr.write(
        `shokunin: ${file} does not exist in ${mainClone}, so it was not copied.\n`,
      );
      continue;
    }
    mkdirSync(dirname(join(worktree, file)), { recursive: true });
    copyFileSync(source, join(worktree, file));
  }
  for (const command of settings.setupCommands) {
    // The setup output goes to stderr, because the hook's stdout must hold
    // only the worktree path.
    const result = spawnSync('sh', ['-c', command], { cwd: worktree, stdio: ['ignore', 2, 2] });
    if (result.status !== 0) {
      throw new Error(`Setup command failed with exit code ${result.status}: ${command}`);
    }
  }
  const marker = markerPath(worktree);
  mkdirSync(dirname(marker), { recursive: true });
  writeFileSync(marker, `${new Date().toISOString()}\n`);
}

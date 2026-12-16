// Gets a /ship worktree ready when the WorktreeCreate hook did not make it,
// for example for a teammate without the hook in their settings. /ship runs
// it at the start, in the worktree:
//   node prepare-worktree.ts <ticket branch>
// It puts the worktree on the ticket branch at the latest origin/<baseBranch>,
// or on the ticket branch from origin when it exists. It moves only a branch
// with no commits of its own. Then it copies the untracked files and runs the
// setup commands, unless the hook already did.

import { git, gitOrThrow, mainClone, repoRoot } from './lib/git.ts';
import { loadSettings } from './lib/settings.ts';
import type { Settings } from './lib/settings.ts';
import { isPrepared, prepareWorktree } from './lib/worktree-setup.ts';

const hasRef = (root: string, ref: string): boolean =>
  git(root, 'show-ref', '--verify', '--quiet', ref) !== null;

function putOnTicketBranch(root: string, branch: string, settings: Settings): void {
  const base = `origin/${settings.baseBranch}`;
  const current = git(root, 'symbolic-ref', '--quiet', '--short', 'HEAD');
  const ownCommits = Number(gitOrThrow(root, 'rev-list', '--count', `${base}..HEAD`));
  const remoteBranch = hasRef(root, `refs/remotes/origin/${branch}`);
  if (current === branch && (ownCommits > 0 || remoteBranch)) {
    return;
  }
  if (ownCommits > 0) {
    throw new Error(
      `The branch ${current ?? 'HEAD'} has ${ownCommits} commits of its own, so it was not moved to ${branch}. Move it by hand.`,
    );
  }
  if (gitOrThrow(root, 'status', '--porcelain', '--untracked-files=no') !== '') {
    throw new Error('The worktree has uncommitted changes, so its branch was not moved.');
  }
  if (remoteBranch) {
    gitOrThrow(root, 'checkout', '--quiet', '-B', branch, '--track', `origin/${branch}`);
  } else if (hasRef(root, `refs/heads/${branch}`) && current !== branch) {
    gitOrThrow(root, 'switch', '--quiet', branch);
  } else {
    gitOrThrow(root, 'checkout', '--quiet', '-B', branch, '--no-track', base);
  }
  // The default worktree branch had no commits of its own, so nothing is lost.
  if (current !== null && current !== branch) {
    gitOrThrow(root, 'branch', '--quiet', '-D', current);
  }
}

function main(branch: string | undefined): void {
  if (branch === undefined) {
    throw new Error('Usage: prepare-worktree.ts <ticket branch>');
  }
  const root = repoRoot(process.cwd());
  const clone = mainClone(process.cwd());
  if (root === null || clone === null) {
    throw new Error('prepare-worktree must run inside a git repo.');
  }
  if (root === clone) {
    throw new Error(
      `This is the main clone, not a worktree. Start /ship with \`claude --worktree ${branch}\`.`,
    );
  }
  const settings = loadSettings(root);
  if (settings === null) {
    throw new Error(`No .shokunin.json in ${root}.`);
  }
  gitOrThrow(root, 'check-ref-format', '--branch', branch);
  gitOrThrow(root, 'fetch', '--quiet', 'origin');
  putOnTicketBranch(root, branch, settings);
  if (!isPrepared(root)) {
    prepareWorktree(clone, root, settings);
  }
  process.stdout.write(`The worktree is ready on ${branch}.\n`);
}

try {
  main(process.argv[2]);
} catch (error) {
  process.stderr.write(`shokunin prepare-worktree: ${(error as Error).message}\n`);
  process.exitCode = 1;
}

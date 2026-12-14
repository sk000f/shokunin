// Marks a /ship run in this worktree, so that the Stop hook checks its finish
// line. Usage, in the worktree:
//   node ship-state.ts start <ticket>   at the start of /ship
//   node ship-state.ts blocked          after /ship posts its question on the ticket
//   node ship-state.ts ci-limit         after two CI fix rounds and a note on the PR
//   node ship-state.ts no-ci            when the repo runs no CI checks for the PR
//   node ship-state.ts review-dir       prints the folder for the review files

import { repoRoot } from './lib/git.ts';
import { readShipState, reviewDir, writeShipState } from './lib/ship-files.ts';

const USAGE = 'Usage: ship-state.ts start <ticket> | blocked | ci-limit | no-ci | review-dir';

function main(args: string[]): void {
  const root = repoRoot(process.cwd());
  if (root === null) {
    throw new Error('ship-state must run inside a git repo.');
  }
  const [command, ticket] = args;
  if (command === 'start' && ticket !== undefined) {
    writeShipState(root, { ticket, status: 'running' });
    return;
  }
  if (command === 'review-dir') {
    process.stdout.write(`${reviewDir(root)}\n`);
    return;
  }
  if (command === 'blocked' || command === 'ci-limit' || command === 'no-ci') {
    const state = readShipState(root);
    if (state === null) {
      throw new Error(
        'No /ship run is recorded in this worktree. Run `ship-state.ts start` first.',
      );
    }
    writeShipState(root, { ...state, status: command });
    return;
  }
  throw new Error(USAGE);
}

try {
  main(process.argv.slice(2));
} catch (error) {
  process.stderr.write(`shokunin ship-state: ${(error as Error).message}\n`);
  process.exitCode = 1;
}

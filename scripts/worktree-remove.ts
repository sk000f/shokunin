// WorktreeRemove hook. It removes the worktree but keeps its branch. git
// refuses to remove a worktree with changes, so no work is lost.

import { z } from 'zod';
import { gitOrThrow, mainClone } from './lib/git.ts';
import { readHookInput } from './lib/hook-io.ts';

const inputSchema = z.object({ cwd: z.string(), worktree_path: z.string() });

try {
  const input = readHookInput(inputSchema);
  const root = mainClone(input.worktree_path) ?? mainClone(input.cwd);
  if (root === null) {
    throw new Error(`${input.worktree_path} is not in a git repo.`);
  }
  gitOrThrow(root, 'worktree', 'remove', input.worktree_path);
} catch (error) {
  process.stderr.write(`shokunin WorktreeRemove: ${(error as Error).message}\n`);
  process.exit(1);
}

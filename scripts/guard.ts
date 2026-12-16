// PreToolUse hook for Bash. While /ship runs in this worktree (see
// ship-state.ts), it denies commands that skip the pre-commit hook, merge a
// PR, push to the base branch, or force push. Other sessions are not changed,
// because some repos push straight to main. See lib/guard-rules.ts for the rules.

import { z } from 'zod';
import { git, repoRoot, run } from './lib/git.ts';
import { checkCommand } from './lib/guard-rules.ts';
import type { GitState } from './lib/guard-rules.ts';
import { readHookInput, writeJson } from './lib/hook-io.ts';
import { baseBranch } from './lib/repo.ts';
import { readShipState } from './lib/ship-files.ts';

const inputSchema = z.object({
  cwd: z.string(),
  tool_input: z.object({ command: z.string() }),
});

const gitState: GitState = {
  currentBranch: (dir) => git(dir, 'symbolic-ref', '--quiet', '--short', 'HEAD'),
  upstreamBranch: (dir) => {
    const upstream = git(dir, 'rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{upstream}');
    return upstream === null ? null : upstream.slice(upstream.indexOf('/') + 1);
  },
  pushDefault: (dir) => git(dir, 'config', '--get', 'push.default'),
  gitAlias: (dir, name) => git(dir, 'config', '--get', `alias.${name}`),
  ghAlias: (name) => {
    const line = (run('.', 'gh', 'alias', 'list') ?? '')
      .split('\n')
      .find((entry) => entry.startsWith(`${name}:`));
    return line === undefined ? null : line.slice(name.length + 1).trim();
  },
};

function deny(reason: string): void {
  writeJson({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: `shokunin guard: ${reason}`,
    },
  });
}

const input = readHookInput(inputSchema);
const root = repoRoot(input.cwd);
if (root !== null && readShipState(root) !== null) {
  const reason = checkCommand(input.tool_input.command, {
    cwd: input.cwd,
    baseBranch: baseBranch(root),
    state: gitState,
  });
  if (reason !== null) {
    deny(reason);
  }
}

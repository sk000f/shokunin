// Stop hook. While /ship runs in this worktree (see ship-state.ts), it checks
// the finish line and sends the agent back once if the line is not reached.
// When the line is reached, it ends the /ship run.

import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { z } from 'zod';
import { git, repoRoot } from './lib/git.ts';
import { finishLineProblems, summarizeChecks } from './lib/finish-line.ts';
import type { FinishFacts, GateResult } from './lib/finish-line.ts';
import { readHookInput, writeJson } from './lib/hook-io.ts';
import { clearShipState, readGateRecord, readShipState } from './lib/ship-files.ts';
import type { ShipState } from './lib/ship-files.ts';
import { loadSettings } from './lib/settings.ts';

const inputSchema = z.object({
  cwd: z.string(),
  stop_hook_active: z.boolean().optional(),
});

const prSchema = z.object({
  number: z.number(),
  statusCheckRollup: z.array(
    z.object({
      name: z.string().optional(),
      context: z.string().optional(),
      status: z.string().optional(),
      conclusion: z.string().nullish(),
      state: z.string().optional(),
    }),
  ),
});

function pullRequest(root: string): Pick<FinishFacts, 'pr' | 'prError'> {
  const result = spawnSync('gh', ['pr', 'view', '--json', 'number,statusCheckRollup'], {
    cwd: root,
    encoding: 'utf8',
  });
  if (result.status === 0) {
    const pr = prSchema.parse(JSON.parse(result.stdout));
    return {
      pr: { number: pr.number, checks: summarizeChecks(pr.statusCheckRollup) },
      prError: null,
    };
  }
  const error = (result.stderr || result.error?.message || 'gh failed').trim();
  return /no pull requests found/i.test(error)
    ? { pr: null, prError: null }
    : { pr: null, prError: error };
}

function gateResult(root: string): GateResult {
  const record = readGateRecord(root);
  if (record === null) {
    return { result: 'missing' };
  }
  if (!record.passed) {
    return { result: 'failed', gate: record.failed ?? 'unknown gate' };
  }
  return record.tree === git(root, 'rev-parse', 'HEAD^{tree}')
    ? { result: 'passed' }
    : { result: 'stale' };
}

// The branch is pushed when origin has its last commit, or when it has no
// commits of its own beyond the base branch.
function isPushed(root: string, branch: string, baseBranch: string): boolean {
  const head = git(root, 'rev-parse', 'HEAD');
  return (
    git(root, 'rev-parse', `refs/remotes/origin/${branch}`) === head ||
    git(root, 'merge-base', '--is-ancestor', 'HEAD', `refs/remotes/origin/${baseBranch}`) !== null
  );
}

function facts(root: string, state: ShipState): FinishFacts {
  const branch = git(root, 'symbolic-ref', '--quiet', '--short', 'HEAD') ?? 'HEAD';
  const baseBranch = loadBaseBranch(root);
  return {
    status: state.status,
    branch,
    clean: git(root, 'status', '--porcelain') === '',
    pushed: isPushed(root, branch, baseBranch),
    gates: gateResult(root),
    ...(state.status === 'blocked' ? { pr: null, prError: null } : pullRequest(root)),
  };
}

function loadBaseBranch(root: string): string {
  try {
    return loadSettings(root)?.baseBranch ?? 'main';
  } catch {
    return 'main';
  }
}

const input = readHookInput(inputSchema);
const root = repoRoot(input.cwd);
const state = root === null ? null : readShipState(root);
if (root !== null && state !== null) {
  const problems = finishLineProblems(
    facts(root, state),
    `node ${join(import.meta.dirname, 'run-gates.ts')}`,
  );
  if (problems.length === 0) {
    clearShipState(root);
  } else if (input.stop_hook_active !== true) {
    // After one bounce, the agent may stop, so that a problem that it cannot
    // fix does not loop.
    writeJson({
      decision: 'block',
      reason: `shokunin: /ship ${state.ticket} has not reached its finish line.\n- ${problems.join('\n- ')}`,
    });
  }
}

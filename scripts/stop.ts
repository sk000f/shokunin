// Stop hook. While /ship runs in this worktree (see ship-state.ts), it checks
// the finish line and sends the agent back once if the line is not reached.
// When the line is reached, it ends the /ship run.

import { join } from 'node:path';
import { z } from 'zod';
import { git, repoRoot, run } from './lib/git.ts';
import { finishLineProblems } from './lib/finish-line.ts';
import type { CheckSummary, FinishFacts, GateResult } from './lib/finish-line.ts';
import { readHookInput, writeJson } from './lib/hook-io.ts';
import { clearShipState, readGateRecord, readShipState } from './lib/ship-files.ts';

const inputSchema = z.object({
  cwd: z.string(),
  stop_hook_active: z.boolean().optional(),
});

const rollupSchema = z.object({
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

const PASSING = new Set(['SUCCESS', 'NEUTRAL', 'SKIPPED']);

function summarize(checks: z.infer<typeof rollupSchema>['statusCheckRollup']): CheckSummary {
  const summary: CheckSummary = { total: checks.length, pending: [], failed: [] };
  for (const check of checks) {
    const name = check.name ?? check.context ?? 'unnamed check';
    // A CheckRun has status and conclusion. A StatusContext has state.
    const result = check.state ?? (check.status === 'COMPLETED' ? check.conclusion : 'PENDING');
    if (result === 'PENDING' || result === 'EXPECTED' || result === null || result === undefined) {
      summary.pending.push(name);
    } else if (!PASSING.has(result)) {
      summary.failed.push(name);
    }
  }
  return summary;
}

function pullRequest(root: string): FinishFacts['pr'] {
  const output = run(root, 'gh', 'pr', 'view', '--json', 'number,statusCheckRollup');
  if (output === null) {
    return null;
  }
  const pr = rollupSchema.parse(JSON.parse(output));
  return { number: pr.number, checks: summarize(pr.statusCheckRollup) };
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

const input = readHookInput(inputSchema);
const root = repoRoot(input.cwd);
const state = root === null ? null : readShipState(root);
if (root !== null && state !== null && input.stop_hook_active !== true) {
  const branch = git(root, 'symbolic-ref', '--quiet', '--short', 'HEAD') ?? 'HEAD';
  const facts: FinishFacts = {
    status: state.status,
    branch,
    clean: git(root, 'status', '--porcelain') === '',
    pushed:
      git(root, 'rev-parse', `refs/remotes/origin/${branch}`) === git(root, 'rev-parse', 'HEAD'),
    gates: gateResult(root),
    pr: state.status === 'blocked' ? null : pullRequest(root),
  };
  const problems = finishLineProblems(facts, `node ${join(import.meta.dirname, 'run-gates.ts')}`);
  if (problems.length === 0) {
    clearShipState(root);
  } else {
    writeJson({
      decision: 'block',
      reason: `shokunin: /ship ${state.ticket} has not reached its finish line.\n- ${problems.join('\n- ')}`,
    });
  }
}

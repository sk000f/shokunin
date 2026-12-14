// The finish line of /ship, which the Stop hook checks. A blocked run needs
// only a clean, pushed branch: the gates already decided what it committed.

import type { ShipState } from './ship-files.ts';

export interface CheckSummary {
  total: number;
  pending: string[];
  failed: string[];
}

export type GateResult =
  | { result: 'passed' }
  | { result: 'failed'; gate: string }
  | { result: 'stale' }
  | { result: 'missing' };

export interface FinishFacts {
  status: ShipState['status'];
  branch: string;
  clean: boolean;
  pushed: boolean;
  gates: GateResult;
  pr: { number: number; checks: CheckSummary } | null;
}

export function finishLineProblems(facts: FinishFacts, runGates: string): string[] {
  const problems: string[] = [];
  if (!facts.clean) {
    problems.push(
      'The working tree has changes. Commit them (the pre-commit hook runs the tests), or remove them.',
    );
  }
  if (!facts.pushed) {
    problems.push(
      `The branch has commits that are not on origin. Push them with \`git push -u origin ${facts.branch}\`.`,
    );
  }
  if (facts.status === 'blocked') {
    return problems;
  }
  problems.push(...gateProblems(facts.gates, runGates));
  if (facts.pr === null) {
    problems.push('No PR exists for this branch. Open one with `gh pr create`.');
  } else if (facts.status === 'running') {
    problems.push(...ciProblems(facts.pr.number, facts.pr.checks));
  }
  return problems;
}

function gateProblems(gates: GateResult, runGates: string): string[] {
  switch (gates.result) {
    case 'passed':
      return [];
    case 'missing':
      return [`No gate run is recorded for this worktree. Run the gates with \`${runGates}\`.`];
    case 'failed':
      return [`The last gate run failed at \`${gates.gate}\`. Fix it, then run \`${runGates}\`.`];
    case 'stale':
      return [`The code changed after the last gate run. Run \`${runGates}\` again.`];
  }
}

function ciProblems(pr: number, checks: CheckSummary): string[] {
  if (checks.total === 0) {
    return [
      `No CI checks are reported on PR #${pr} yet. Wait with \`gh pr checks ${pr} --watch\`.`,
    ];
  }
  if (checks.pending.length > 0) {
    return [
      `CI checks are still running: ${checks.pending.join(', ')}. Wait with \`gh pr checks ${pr} --watch\`.`,
    ];
  }
  if (checks.failed.length > 0) {
    return [
      `CI checks failed: ${checks.failed.join(', ')}. Read the failed log, fix the problem, push, and wait again. ` +
        'After two fix rounds, leave a note on the PR and record the limit with `ship-state.ts ci-limit`.',
    ];
  }
  return [];
}

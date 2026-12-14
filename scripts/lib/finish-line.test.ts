import { describe, expect, test } from 'vitest';
import { finishLineProblems, summarizeChecks } from './finish-line.ts';
import type { FinishFacts } from './finish-line.ts';

const done: FinishFacts = {
  status: 'running',
  branch: 'mg-231-fix',
  clean: true,
  pushed: true,
  gates: { result: 'passed' },
  pr: { number: 12, checks: { total: 2, pending: [], failed: [] } },
  prError: null,
};

const RUN_GATES = 'node run-gates.ts';

describe('finishLineProblems', (): void => {
  test('finds nothing when every check passes', (): void => {
    // Act
    const problems = finishLineProblems(done, RUN_GATES);

    // Assert
    expect(problems).toEqual([]);
  });

  test.each<[string, Partial<FinishFacts>, RegExp]>([
    ['a dirty working tree', { clean: false }, /working tree has changes/],
    ['unpushed commits', { pushed: false }, /git push -u origin mg-231-fix/],
    ['no gate run', { gates: { result: 'missing' } }, /node run-gates\.ts/],
    ['a failed gate', { gates: { result: 'failed', gate: 'pnpm lint' } }, /pnpm lint/],
    ['a stale gate run', { gates: { result: 'stale' } }, /changed after the last gate run/],
    ['no PR', { pr: null }, /gh pr create/],
    [
      'pending CI',
      { pr: { number: 12, checks: { total: 1, pending: ['build'], failed: [] } } },
      /gh pr checks 12 --watch/,
    ],
    [
      'failed CI',
      { pr: { number: 12, checks: { total: 1, pending: [], failed: ['e2e'] } } },
      /CI checks failed: e2e/,
    ],
    [
      'no CI checks yet',
      { pr: { number: 12, checks: { total: 0, pending: [], failed: [] } } },
      /No CI checks/,
    ],
  ])('reports %s', (_name: string, facts: Partial<FinishFacts>, message: RegExp): void => {
    // Act
    const problems = finishLineProblems({ ...done, ...facts }, RUN_GATES);

    // Assert
    expect(problems.join('\n')).toMatch(message);
  });

  test('accepts failed CI once /ship reached the limit of fix rounds', (): void => {
    // Arrange
    const facts: FinishFacts = {
      ...done,
      status: 'ci-limit',
      pr: { number: 12, checks: { total: 1, pending: [], failed: ['e2e'] } },
    };

    // Act
    const problems = finishLineProblems(facts, RUN_GATES);

    // Assert
    expect(problems).toEqual([]);
  });

  test('accepts a PR with no CI checks once /ship records that the repo has no CI', (): void => {
    // Arrange
    const facts: FinishFacts = {
      ...done,
      status: 'no-ci',
      pr: { number: 12, checks: { total: 0, pending: [], failed: [] } },
    };

    // Act
    const problems = finishLineProblems(facts, RUN_GATES);

    // Assert
    expect(problems).toEqual([]);
  });

  test('reports a gh failure as itself, not as a missing PR', (): void => {
    // Act
    const problems = finishLineProblems(
      { ...done, pr: null, prError: 'HTTP 401: Bad credentials' },
      RUN_GATES,
    );

    // Assert
    expect(problems).toEqual([
      'gh could not read the PR: HTTP 401: Bad credentials. Fix gh, for example with `gh auth status`, then stop again.',
    ]);
  });

  test('accepts no PR when /ship is blocked', (): void => {
    // Act
    const problems = finishLineProblems({ ...done, status: 'blocked', pr: null }, RUN_GATES);

    // Assert
    expect(problems).toEqual([]);
  });

  test('still needs a clean, pushed branch when /ship is blocked', (): void => {
    // Act
    const problems = finishLineProblems(
      { ...done, status: 'blocked', pr: null, pushed: false },
      RUN_GATES,
    );

    // Assert
    expect(problems).toHaveLength(1);
  });
});

describe('summarizeChecks', (): void => {
  test('counts passing, pending, and failed checks of both kinds', (): void => {
    // Arrange
    const rollup = [
      { __typename: 'CheckRun', name: 'build', status: 'COMPLETED', conclusion: 'SUCCESS' },
      { __typename: 'CheckRun', name: 'lint', status: 'COMPLETED', conclusion: 'SKIPPED' },
      { __typename: 'CheckRun', name: 'e2e', status: 'IN_PROGRESS', conclusion: '' },
      { __typename: 'CheckRun', name: 'unit', status: 'COMPLETED', conclusion: 'FAILURE' },
      { __typename: 'CheckRun', name: 'deploy', status: 'COMPLETED', conclusion: 'CANCELLED' },
      { __typename: 'StatusContext', context: 'vercel', state: 'PENDING' },
      { __typename: 'StatusContext', context: 'coverage', state: 'ERROR' },
      { __typename: 'StatusContext', context: 'license', state: 'SUCCESS' },
    ];

    // Act
    const summary = summarizeChecks(rollup);

    // Assert
    expect(summary).toEqual({
      total: 8,
      pending: ['e2e', 'vercel'],
      failed: ['unit', 'deploy', 'coverage'],
    });
  });
});

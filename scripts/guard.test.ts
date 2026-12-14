import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { makeRepo, runHook } from './lib/test-repo.ts';
import type { TestRepo } from './lib/test-repo.ts';

const bash = (cwd: string, command: string): object => ({
  hook_event_name: 'PreToolUse',
  tool_name: 'Bash',
  tool_input: { command },
  cwd,
});

const decision = (stdout: string): string | undefined =>
  stdout === ''
    ? undefined
    : (JSON.parse(stdout) as { hookSpecificOutput: { permissionDecision: string } })
        .hookSpecificOutput.permissionDecision;

describe('guard hook in a repo with .shokunin.json', (): void => {
  let repo: TestRepo;

  beforeEach((): void => {
    repo = makeRepo({ settings: { linearTeam: 'MG', gates: ['true'] } });
  });

  afterEach((): void => {
    repo.remove();
  });

  test('denies a force push', (): void => {
    // Act
    const run = runHook('guard.ts', bash(repo.dir, 'git push --force origin feature'));

    // Assert
    expect(decision(run.stdout)).toBe('deny');
  });

  test('denies a bare push while the real branch is main', (): void => {
    // Act
    const run = runHook('guard.ts', bash(repo.dir, 'git push'));

    // Assert
    expect(decision(run.stdout)).toBe('deny');
  });

  test('allows a bare push from a feature branch', (): void => {
    // Arrange
    repo.git('switch', '--quiet', '-c', 'feature');

    // Act
    const run = runHook('guard.ts', bash(repo.dir, 'git push'));

    // Assert
    expect(run.stdout).toBe('');
  });

  test('denies a git alias in the repo that force pushes', (): void => {
    // Arrange
    repo.git('switch', '--quiet', '-c', 'feature');
    repo.git('config', 'alias.yolo', 'push -f');

    // Act
    const run = runHook('guard.ts', bash(repo.dir, 'git yolo origin feature'));

    // Assert
    expect(decision(run.stdout)).toBe('deny');
  });

  test('gives the agent a reason for the denial', (): void => {
    // Act
    const run = runHook('guard.ts', bash(repo.dir, 'gh pr merge 1'));

    // Assert
    expect(run.stdout).toContain('never merge');
  });

  test('denies every command when .shokunin.json is broken', (): void => {
    // Arrange
    repo.write('.shokunin.json', '{}');

    // Act
    const run = runHook('guard.ts', bash(repo.dir, 'git status'));

    // Assert
    expect(decision(run.stdout)).toBe('deny');
  });
});

describe('guard hook in a repo without .shokunin.json', (): void => {
  let repo: TestRepo;

  beforeEach((): void => {
    repo = makeRepo();
  });

  afterEach((): void => {
    repo.remove();
  });

  test('allows a force push', (): void => {
    // Act
    const run = runHook('guard.ts', bash(repo.dir, 'git push --force origin main'));

    // Assert
    expect(run.stdout).toBe('');
  });
});

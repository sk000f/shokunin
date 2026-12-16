import { spawnSync } from 'node:child_process';
import { mkdirSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { readGateRecord, workingTreeId } from './lib/ship-files.ts';
import { makeRepo, SCRIPTS_DIR } from './lib/test-repo.ts';
import type { TestRepo } from './lib/test-repo.ts';

const runGates = (cwd: string): { status: number | null; output: string } => {
  const result = spawnSync('node', [join(SCRIPTS_DIR, 'run-gates.ts')], { cwd, encoding: 'utf8' });
  return { status: result.status, output: result.stdout + result.stderr };
};

const lines = (count: number): string => 'x\n'.repeat(count);

const gateScript = (repo: TestRepo, command: string): void => {
  repo.write('package.json', JSON.stringify({ scripts: { 'check:agent': command } }));
};

describe('run-gates', (): void => {
  let repo: TestRepo;

  beforeEach((): void => {
    repo = makeRepo();
    gateScript(repo, 'true');
    repo.git('add', '-A');
    repo.git('commit', '--quiet', '-m', 'gate script');
    repo.git('push', '--quiet');
    repo.git('switch', '--quiet', '-c', 'feature');
  });

  afterEach((): void => {
    repo.remove();
  });

  test('passes when the gate passes', (): void => {
    // Act
    const run = runGates(repo.dir);

    // Assert
    expect(run.status).toBe(0);
  });

  test('records a pass for the current working tree', (): void => {
    // Act
    runGates(repo.dir);

    // Assert
    expect(readGateRecord(repo.dir)).toEqual({
      passed: true,
      tree: workingTreeId(repo.dir),
      failed: null,
    });
  });

  test('records the gate that failed', (): void => {
    // Arrange
    gateScript(repo, 'exit 1');

    // Act
    runGates(repo.dir);

    // Assert
    expect(readGateRecord(repo.dir)?.failed).toBe('npm run check:agent');
  });

  test('fails when the branch pushes a file over the limit', (): void => {
    // Arrange
    repo.write('big.ts', lines(1001));

    // Act
    const run = runGates(repo.dir);

    // Assert
    expect(run.output).toContain('big.ts is new with 1001 lines (limit 1000)');
  });

  test('ignores lockfiles and generated files', (): void => {
    // Arrange
    repo.write('package-lock.json', lines(1500));
    repo.write('.gitattributes', 'schema.json linguist-generated=true\n');
    repo.write('schema.json', lines(1500));

    // Act
    const run = runGates(repo.dir);

    // Assert
    expect(run.status).toBe(0);
  });

  test('skips a path that is not a regular file', (): void => {
    // Arrange
    mkdirSync(join(repo.dir, 'folder'));
    symlinkSync(join(repo.dir, 'folder'), join(repo.dir, 'link'));

    // Act
    const run = runGates(repo.dir);

    // Assert
    expect(run.status).toBe(0);
  });

  test('counts the blank lines at the end of a file on the base branch', (): void => {
    // Arrange
    repo.git('switch', '--quiet', 'main');
    repo.write('big.ts', `${lines(998)}\n\n\n`);
    repo.git('add', 'big.ts');
    repo.git('commit', '--quiet', '-m', 'big file');
    repo.git('push', '--quiet');
    repo.git('switch', '--quiet', '-C', 'feature');
    repo.write('big.ts', `y\n${lines(997)}\n\n\n`);

    // Act
    const run = runGates(repo.dir);

    // Assert
    expect(run.status).toBe(0);
  });

  test('fails and names the script to add when the repo has no gate script', (): void => {
    // Arrange
    repo.write('package.json', JSON.stringify({ scripts: {} }));

    // Act
    const run = runGates(repo.dir);

    // Assert
    expect(run.output).toContain('check:agent');

    // Annihilate — afterEach removes the temporary repo
  });
});

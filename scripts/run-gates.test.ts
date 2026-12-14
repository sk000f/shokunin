import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, symlinkSync } from 'node:fs';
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

describe('run-gates', (): void => {
  let repo: TestRepo;

  beforeEach((): void => {
    repo = makeRepo({
      settings: { linearTeam: 'MG', gates: ['true', 'touch second-ran'], maxFileLines: 100 },
    });
    repo.write('.gitignore', 'second-ran\n');
    repo.git('add', '-A');
    repo.git('commit', '--quiet', '-m', 'ignore marker');
    repo.git('push', '--quiet');
    repo.git('switch', '--quiet', '-c', 'feature');
  });

  afterEach((): void => {
    repo.remove();
  });

  test('passes when every gate passes', (): void => {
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

  test('stops at the first gate that fails', (): void => {
    // Arrange
    repo.write(
      '.shokunin.json',
      JSON.stringify({ linearTeam: 'MG', gates: ['exit 1', 'touch second-ran'] }),
    );

    // Act
    const run = runGates(repo.dir);

    // Assert
    expect([run.status, existsSync(join(repo.dir, 'second-ran'))]).toEqual([1, false]);
  });

  test('records the gate that failed', (): void => {
    // Arrange
    repo.write('.shokunin.json', JSON.stringify({ linearTeam: 'MG', gates: ['exit 1'] }));

    // Act
    runGates(repo.dir);

    // Assert
    expect(readGateRecord(repo.dir)?.failed).toBe('exit 1');
  });

  test('fails when the branch pushes a file over the limit', (): void => {
    // Arrange
    repo.write('big.ts', lines(101));

    // Act
    const run = runGates(repo.dir);

    // Assert
    expect(run.output).toContain('big.ts is new with 101 lines (limit 100)');
  });

  test('ignores lockfiles and generated files', (): void => {
    // Arrange
    repo.write('pnpm-lock.yaml', lines(500));
    repo.write('.gitattributes', 'schema.json linguist-generated=true\n');
    repo.write('schema.json', lines(500));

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
    repo.write('big.ts', `${lines(98)}\n\n\n`);
    repo.git('add', 'big.ts');
    repo.git('commit', '--quiet', '-m', 'big file');
    repo.git('push', '--quiet');
    repo.git('switch', '--quiet', '-C', 'feature');
    repo.write('big.ts', `y\n${lines(97)}\n\n\n`);

    // Act
    const run = runGates(repo.dir);

    // Assert
    expect(run.status).toBe(0);
  });

  test('fails without .shokunin.json', (): void => {
    // Arrange
    repo.git('rm', '--quiet', '.shokunin.json');

    // Act
    const run = runGates(repo.dir);

    // Assert
    expect(run.output).toContain('.shokunin.json');
  });
});

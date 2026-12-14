import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { readShipState } from './lib/ship-files.ts';
import { makeRepo, runHook, SCRIPTS_DIR } from './lib/test-repo.ts';
import type { TestRepo } from './lib/test-repo.ts';

const shipStateRun = (cwd: string, ...args: string[]): ReturnType<typeof spawnSync> =>
  spawnSync('node', [join(SCRIPTS_DIR, 'ship-state.ts'), ...args], { cwd, encoding: 'utf8' });

const shipState = (cwd: string, ...args: string[]): number | null =>
  shipStateRun(cwd, ...args).status;

const stop = (cwd: string, active = false): ReturnType<typeof runHook> =>
  runHook('stop.ts', { hook_event_name: 'Stop', cwd, stop_hook_active: active });

describe('ship-state', (): void => {
  let repo: TestRepo;

  beforeEach((): void => {
    repo = makeRepo({ settings: { linearTeam: 'MG', gates: ['true'] } });
  });

  afterEach((): void => {
    repo.remove();
  });

  test('start records a running /ship for the ticket', (): void => {
    // Act
    shipState(repo.dir, 'start', 'MG-231');

    // Assert
    expect(readShipState(repo.dir)).toEqual({ ticket: 'MG-231', status: 'running' });
  });

  test('blocked changes the status of the run', (): void => {
    // Arrange
    shipState(repo.dir, 'start', 'MG-231');

    // Act
    shipState(repo.dir, 'blocked');

    // Assert
    expect(readShipState(repo.dir)?.status).toBe('blocked');
  });

  test('no-ci records that the repo runs no CI for the PR', (): void => {
    // Arrange
    shipState(repo.dir, 'start', 'MG-231');

    // Act
    shipState(repo.dir, 'no-ci');

    // Assert
    expect(readShipState(repo.dir)?.status).toBe('no-ci');
  });

  test('review-dir creates and prints a folder outside the working tree', (): void => {
    // Act
    const path = String(shipStateRun(repo.dir, 'review-dir').stdout).trim();

    // Assert
    expect([path, existsSync(path)]).toEqual([join(repo.dir, '.git', 'shokunin', 'review'), true]);
  });

  test('blocked fails when no /ship runs', (): void => {
    // Act
    const status = shipState(repo.dir, 'blocked');

    // Assert
    expect(status).not.toBe(0);
  });
});

describe('Stop hook', (): void => {
  let repo: TestRepo;

  beforeEach((): void => {
    repo = makeRepo({ settings: { linearTeam: 'MG', gates: ['true'] } });
    repo.git('switch', '--quiet', '-c', 'feature');
    repo.git('push', '--quiet', '-u', 'origin', 'feature');
  });

  afterEach((): void => {
    repo.remove();
  });

  test('does nothing when no /ship runs', (): void => {
    // Arrange
    repo.write('dirty.txt', 'x\n');

    // Act
    const run = stop(repo.dir);

    // Assert
    expect(run.stdout).toBe('');
  });

  test('sends the agent back when the finish line is not reached', (): void => {
    // Arrange
    shipState(repo.dir, 'start', 'MG-231');
    repo.write('dirty.txt', 'x\n');

    // Act
    const run = stop(repo.dir);

    // Assert
    expect(JSON.parse(run.stdout)).toMatchObject({
      decision: 'block',
      reason: expect.stringContaining('working tree has changes'),
    });
  });

  test('sends the agent back only once', (): void => {
    // Arrange
    shipState(repo.dir, 'start', 'MG-231');
    repo.write('dirty.txt', 'x\n');

    // Act
    const run = stop(repo.dir, true);

    // Assert
    expect(run.stdout).toBe('');
  });

  test('ends a finished run on the stop after a bounce, without blocking', (): void => {
    // Arrange
    shipState(repo.dir, 'start', 'MG-231');
    shipState(repo.dir, 'blocked');

    // Act
    const run = stop(repo.dir, true);

    // Assert
    expect([run.stdout, readShipState(repo.dir)]).toEqual(['', null]);
  });

  test('lets a blocked run stop when the branch has no commits of its own', (): void => {
    // Arrange
    repo.git('switch', '--quiet', '-c', 'not-pushed');
    shipState(repo.dir, 'start', 'MG-231');
    shipState(repo.dir, 'blocked');

    // Act
    const run = stop(repo.dir);

    // Assert
    expect(run.stdout).toBe('');
  });

  test('lets a blocked run with a clean, pushed branch stop, and ends the run', (): void => {
    // Arrange
    shipState(repo.dir, 'start', 'MG-231');
    shipState(repo.dir, 'blocked');

    // Act
    const run = stop(repo.dir);

    // Assert
    expect([run.stdout, readShipState(repo.dir)]).toEqual(['', null]);
  });
});

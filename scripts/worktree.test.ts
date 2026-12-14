import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { makeRepo, runHook } from './lib/test-repo.ts';
import type { TestRepo } from './lib/test-repo.ts';

const create = (repo: TestRepo, name: string): ReturnType<typeof runHook> =>
  runHook('worktree-create.ts', { hook_event_name: 'WorktreeCreate', cwd: repo.dir, name });

// The path of a new worktree. It throws when the hook fails, so that a test
// never writes to an empty path, which is the folder that runs the tests.
const createdPath = (repo: TestRepo, name: string): string => {
  const run = create(repo, name);
  const path = run.stdout.trim();
  if (run.status !== 0 || path === '') {
    throw new Error(`WorktreeCreate failed: ${run.stderr}`);
  }
  return path;
};

const remove = (repo: TestRepo, path: string): ReturnType<typeof runHook> =>
  runHook('worktree-remove.ts', {
    hook_event_name: 'WorktreeRemove',
    cwd: repo.dir,
    worktree_path: path,
  });

const gitIn = (dir: string, ...args: string[]): string =>
  execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim();

const settings = {
  linearTeam: 'MG',
  gates: ['true'],
  copyFiles: ['.env', 'apps/web/.env.local', 'missing.env'],
  setupCommands: ['echo noisy setup output', 'touch setup-ran'],
};

describe('WorktreeCreate in a repo with .shokunin.json', (): void => {
  let repo: TestRepo;

  beforeEach((): void => {
    repo = makeRepo({ settings });
    repo.write('.gitignore', '.env\n.env.local\nsetup-ran\n');
    repo.git('add', '-A');
    repo.git('commit', '--quiet', '-m', 'ignore env files');
    repo.git('push', '--quiet');
    repo.write('.env', 'SECRET=1\n');
    repo.write('apps/web/.env.local', 'LOCAL=1\n');
  });

  afterEach((): void => {
    repo.remove();
  });

  test('prints only the worktree path, next to the repo', (): void => {
    // Act
    const run = create(repo, 'mg-231-fix');

    // Assert
    expect(run.stdout.trim()).toBe(join(repo.root, 'repo-worktrees', 'mg-231-fix'));
  });

  test('creates the branch named after the worktree', (): void => {
    // Act
    const path = createdPath(repo, 'mg-231-fix');

    // Assert
    expect(gitIn(path, 'branch', '--show-current')).toBe('mg-231-fix');
  });

  test('starts from the latest origin/main, not the local main', (): void => {
    // Arrange
    const other = join(repo.root, 'other');
    execFileSync('git', ['clone', '--quiet', repo.origin, other]);
    writeFileSync(join(other, 'new.txt'), 'new\n');
    gitIn(other, 'add', '-A');
    gitIn(other, '-c', 'user.email=a@b.c', '-c', 'user.name=A', 'commit', '--quiet', '-m', 'new');
    gitIn(other, 'push', '--quiet');

    // Act
    const path = createdPath(repo, 'mg-231-fix');

    // Assert
    expect(gitIn(path, 'rev-parse', 'HEAD')).toBe(gitIn(other, 'rev-parse', 'HEAD'));
  });

  test('does not track the base branch, so a bare push cannot reach it', (): void => {
    // Act
    const path = createdPath(repo, 'mg-231-fix');

    // Assert
    expect(() => gitIn(path, 'rev-parse', '--abbrev-ref', '@{upstream}')).toThrow();
  });

  test('copies the untracked files that exist', (): void => {
    // Act
    const path = createdPath(repo, 'mg-231-fix');

    // Assert
    expect(readFileSync(join(path, 'apps/web/.env.local'), 'utf8')).toBe('LOCAL=1\n');
  });

  test('runs the setup commands in the worktree', (): void => {
    // Act
    const path = createdPath(repo, 'mg-231-fix');

    // Assert
    expect(existsSync(join(path, 'setup-ran'))).toBe(true);
  });

  test('fails when a setup command fails', (): void => {
    // Arrange
    repo.write('.shokunin.json', JSON.stringify({ ...settings, setupCommands: ['exit 3'] }));

    // Act
    const run = create(repo, 'mg-231-fix');

    // Assert
    expect(run.status).not.toBe(0);
  });

  test('uses the worktree folder name from the settings', (): void => {
    // Arrange
    repo.write('.shokunin.json', JSON.stringify({ ...settings, worktreeDir: 'mg-worktrees' }));

    // Act
    const run = create(repo, 'mg-231-fix');

    // Assert
    expect(run.stdout.trim()).toBe(join(repo.root, 'mg-worktrees', 'mg-231-fix'));
  });

  test('flattens a branch name with a slash into one folder', (): void => {
    // Act
    const run = create(repo, 'sk/mg-231-fix');

    // Assert
    expect(run.stdout.trim()).toBe(join(repo.root, 'repo-worktrees', 'sk+mg-231-fix'));
  });

  test('continues a branch that already exists on origin', (): void => {
    // Arrange
    repo.git('switch', '--quiet', '-c', 'mg-231-fix');
    repo.write('work.txt', 'work\n');
    repo.git('add', 'work.txt');
    repo.git('commit', '--quiet', '-m', 'work');
    repo.git('push', '--quiet', '-u', 'origin', 'mg-231-fix');
    repo.git('switch', '--quiet', 'main');
    repo.git('branch', '--quiet', '-D', 'mg-231-fix');

    // Act
    const path = createdPath(repo, 'mg-231-fix');

    // Assert
    expect(existsSync(join(path, 'work.txt'))).toBe(true);
  });

  test('reuses a worktree that already exists', (): void => {
    // Arrange
    const first = createdPath(repo, 'mg-231-fix');

    // Act
    const second = create(repo, 'mg-231-fix');

    // Assert
    expect(second.stdout.trim()).toBe(first);
  });

  test('rejects a name that is not a valid branch name', (): void => {
    // Act
    const run = create(repo, '../escape');

    // Assert
    expect(run.status).not.toBe(0);
  });
});

describe('WorktreeCreate in a repo without .shokunin.json', (): void => {
  let repo: TestRepo;

  beforeEach((): void => {
    repo = makeRepo();
  });

  afterEach((): void => {
    repo.remove();
  });

  test("uses Claude Code's default folder and branch", (): void => {
    // Act
    const path = createdPath(repo, 'spike');

    // Assert
    expect([path, gitIn(path, 'branch', '--show-current')]).toEqual([
      join(repo.dir, '.claude', 'worktrees', 'spike'),
      'worktree-spike',
    ]);
  });
});

describe('WorktreeRemove', (): void => {
  let repo: TestRepo;

  beforeEach((): void => {
    repo = makeRepo({ settings: { linearTeam: 'MG', gates: ['true'] } });
  });

  afterEach((): void => {
    repo.remove();
  });

  test('removes a clean worktree', (): void => {
    // Arrange
    const path = createdPath(repo, 'mg-231-fix');

    // Act
    remove(repo, path);

    // Assert
    expect(existsSync(path)).toBe(false);
  });

  test('keeps a worktree that has changes, and fails', (): void => {
    // Arrange
    const path = createdPath(repo, 'mg-231-fix');
    writeFileSync(join(path, 'README.md'), 'changed\n');

    // Act
    const run = remove(repo, path);

    // Assert
    expect([run.status !== 0, existsSync(path)]).toEqual([true, true]);
  });
});

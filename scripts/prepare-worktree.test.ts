import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { makeRepo, SCRIPTS_DIR } from './lib/test-repo.ts';
import type { TestRepo } from './lib/test-repo.ts';

// A package with no dependencies, so that `npm ci` runs offline. Its
// postinstall script counts the installs.
const packageJson = JSON.stringify({
  name: 'app',
  version: '1.0.0',
  scripts: { postinstall: 'echo ran >> setup-count' },
});
const packageLock = JSON.stringify({
  name: 'app',
  version: '1.0.0',
  lockfileVersion: 3,
  requires: true,
  packages: { '': { name: 'app', version: '1.0.0' } },
});

const gitIn = (dir: string, ...args: string[]): string =>
  execFileSync('git', args, {
    cwd: dir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();

const prepare = (cwd: string, branch: string): ReturnType<typeof spawnSync> =>
  spawnSync('node', [join(SCRIPTS_DIR, 'prepare-worktree.ts'), branch], { cwd, encoding: 'utf8' });

describe('prepare-worktree in a default Claude Code worktree', (): void => {
  let repo: TestRepo;
  let worktree: string;

  beforeEach((): void => {
    repo = makeRepo();
    repo.write('.gitignore', '.env*\nsetup-count\nnode_modules\n');
    repo.write('package.json', packageJson);
    repo.write('package-lock.json', packageLock);
    repo.git('add', '-A');
    repo.git('commit', '--quiet', '-m', 'ignore env');
    repo.git('push', '--quiet');
    repo.write('.env', 'SECRET=1\n');
    repo.write('apps/web/.env.local', 'WEB=1\n');
    // origin/main moves on, and the local main stays behind.
    const other = join(repo.root, 'other');
    execFileSync('git', ['clone', '--quiet', repo.origin, other]);
    writeFileSync(join(other, 'new.txt'), 'new\n');
    gitIn(other, 'add', '-A');
    gitIn(other, '-c', 'user.email=a@b.c', '-c', 'user.name=A', 'commit', '--quiet', '-m', 'new');
    gitIn(other, 'push', '--quiet');
    // What Claude Code makes without the worktree hooks.
    worktree = join(repo.dir, '.claude', 'worktrees', 'mg-231-fix');
    repo.git('worktree', 'add', '--quiet', '-b', 'worktree-mg-231-fix', worktree, 'main');
  });

  afterEach((): void => {
    repo.remove();
  });

  test('renames the branch to the ticket branch', (): void => {
    // Act
    prepare(worktree, 'mg-231-fix');

    // Assert
    expect(gitIn(worktree, 'branch', '--show-current')).toBe('mg-231-fix');
  });

  test('removes the leftover default branch', (): void => {
    // Act
    prepare(worktree, 'mg-231-fix');

    // Assert
    expect(repo.git('branch', '--list', 'worktree-mg-231-fix')).toBe('');
  });

  test('moves the branch to the latest origin/main', (): void => {
    // Act
    prepare(worktree, 'mg-231-fix');

    // Assert
    expect(gitIn(worktree, 'rev-parse', 'HEAD')).toBe(repo.git('rev-parse', 'origin/main'));
  });

  test('leaves the branch without an upstream', (): void => {
    // Act
    prepare(worktree, 'mg-231-fix');

    // Assert
    expect(() => gitIn(worktree, 'rev-parse', '--abbrev-ref', '@{upstream}')).toThrow();
  });

  test('copies the ignored .env files from the main clone', (): void => {
    // Act
    prepare(worktree, 'mg-231-fix');

    // Assert
    expect(readFileSync(join(worktree, '.env'), 'utf8')).toBe('SECRET=1\n');

    // Annihilate — afterEach removes the temporary repo
  });

  test('copies an ignored .env file in a subfolder', (): void => {
    // Act
    prepare(worktree, 'mg-231-fix');

    // Assert
    expect(readFileSync(join(worktree, 'apps/web/.env.local'), 'utf8')).toBe('WEB=1\n');

    // Annihilate — afterEach removes the temporary repo
  });

  test('keeps a .env file that the worktree already has', (): void => {
    // Arrange
    writeFileSync(join(worktree, '.env'), 'MINE=1\n');

    // Act
    prepare(worktree, 'mg-231-fix');

    // Assert
    expect(readFileSync(join(worktree, '.env'), 'utf8')).toBe('MINE=1\n');

    // Annihilate — afterEach removes the temporary repo
  });

  test('installs the dependencies only once', (): void => {
    // Act
    prepare(worktree, 'mg-231-fix');
    prepare(worktree, 'mg-231-fix');

    // Assert
    expect(readFileSync(join(worktree, 'setup-count'), 'utf8')).toBe('ran\n');
  });

  test('continues the ticket branch when it already exists on origin', (): void => {
    // Arrange
    repo.git('switch', '--quiet', '-c', 'mg-231-fix');
    repo.write('work.txt', 'work\n');
    repo.git('add', 'work.txt');
    repo.git('commit', '--quiet', '-m', 'work');
    repo.git('push', '--quiet', '-u', 'origin', 'mg-231-fix');
    repo.git('switch', '--quiet', 'main');
    repo.git('branch', '--quiet', '-D', 'mg-231-fix');

    // Act
    prepare(worktree, 'mg-231-fix');

    // Assert
    expect(existsSync(join(worktree, 'work.txt'))).toBe(true);
  });

  test('refuses to move a branch that has commits of its own', (): void => {
    // Arrange
    writeFileSync(join(worktree, 'mine.txt'), 'mine\n');
    gitIn(worktree, 'add', 'mine.txt');
    gitIn(worktree, 'commit', '--quiet', '-m', 'mine');

    // Act
    const run = prepare(worktree, 'mg-231-fix');

    // Assert
    expect([run.status, gitIn(worktree, 'branch', '--show-current')]).toEqual([
      1,
      'worktree-mg-231-fix',
    ]);
  });
});

describe('prepare-worktree in the main clone', (): void => {
  let repo: TestRepo;

  beforeEach((): void => {
    repo = makeRepo();
  });

  afterEach((): void => {
    repo.remove();
  });

  test('refuses, because /ship needs its own worktree', (): void => {
    // Act
    const run = prepare(repo.dir, 'mg-231-fix');

    // Assert
    expect(run.status).toBe(1);
  });
});

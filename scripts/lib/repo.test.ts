import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { baseBranch, gateCommand, installCommand } from './repo.ts';
import { makeRepo } from './test-repo.ts';
import type { TestRepo } from './test-repo.ts';

const packageJson = (fields: object): string => JSON.stringify(fields);

describe('baseBranch', (): void => {
  let repo: TestRepo;

  beforeEach((): void => {
    repo = makeRepo();
  });

  afterEach((): void => {
    repo.remove();
  });

  test('is the branch that origin/HEAD points at', (): void => {
    // Arrange
    repo.git('push', '--quiet', 'origin', 'main:trunk');
    repo.git('symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/trunk');

    // Act
    const branch = baseBranch(repo.dir);

    // Assert
    expect(branch).toBe('trunk');

    // Annihilate — afterEach removes the temporary repo
  });

  test('is main when origin/HEAD is not set', (): void => {
    // Arrange — the clone of an empty origin has no origin/HEAD

    // Act
    const branch = baseBranch(repo.dir);

    // Assert
    expect(branch).toBe('main');

    // Annihilate — afterEach removes the temporary repo
  });
});

describe('gateCommand', (): void => {
  let repo: TestRepo;

  beforeEach((): void => {
    repo = makeRepo();
  });

  afterEach((): void => {
    repo.remove();
  });

  test('prefers the check:agent script', (): void => {
    // Arrange
    repo.write('package.json', packageJson({ scripts: { check: 'a', 'check:agent': 'b' } }));
    repo.write('pnpm-lock.yaml', '');

    // Act
    const command = gateCommand(repo.dir);

    // Assert
    expect(command).toBe('pnpm run check:agent');

    // Annihilate — afterEach removes the temporary repo
  });

  test('falls back to the check script', (): void => {
    // Arrange
    repo.write('package.json', packageJson({ scripts: { check: 'a' } }));
    repo.write('bun.lock', '');

    // Act
    const command = gateCommand(repo.dir);

    // Assert
    expect(command).toBe('bun run check');

    // Annihilate — afterEach removes the temporary repo
  });

  test('uses the package manager that package.json names', (): void => {
    // Arrange
    repo.write(
      'package.json',
      packageJson({ packageManager: 'yarn@4.5.0', scripts: { check: 'a' } }),
    );

    // Act
    const command = gateCommand(repo.dir);

    // Assert
    expect(command).toBe('yarn run check');

    // Annihilate — afterEach removes the temporary repo
  });

  test('uses npm when no lockfile names another package manager', (): void => {
    // Arrange
    repo.write('package.json', packageJson({ scripts: { check: 'a' } }));

    // Act
    const command = gateCommand(repo.dir);

    // Assert
    expect(command).toBe('npm run check');

    // Annihilate — afterEach removes the temporary repo
  });

  test('is null when package.json has no check script', (): void => {
    // Arrange
    repo.write('package.json', packageJson({ scripts: { test: 'a' } }));

    // Act
    const command = gateCommand(repo.dir);

    // Assert
    expect(command).toBeNull();

    // Annihilate — afterEach removes the temporary repo
  });

  test('is null without package.json', (): void => {
    // Act
    const command = gateCommand(repo.dir);

    // Assert
    expect(command).toBeNull();

    // Annihilate — afterEach removes the temporary repo
  });
});

describe('installCommand', (): void => {
  let repo: TestRepo;

  beforeEach((): void => {
    repo = makeRepo();
  });

  afterEach((): void => {
    repo.remove();
  });

  test('installs from the lockfile without changing it', (): void => {
    // Arrange
    repo.write('package.json', packageJson({}));
    repo.write('pnpm-lock.yaml', '');

    // Act
    const command = installCommand(repo.dir);

    // Assert
    expect(command).toBe('pnpm install --frozen-lockfile');

    // Annihilate — afterEach removes the temporary repo
  });

  test('is null without package.json', (): void => {
    // Act
    const command = installCommand(repo.dir);

    // Assert
    expect(command).toBeNull();

    // Annihilate — afterEach removes the temporary repo
  });
});

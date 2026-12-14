import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { loadSettings, parseSettings } from './settings.ts';

describe('parseSettings', (): void => {
  test('fills the defaults for optional fields', (): void => {
    // Arrange
    const raw = { linearTeam: 'MG', gates: ['pnpm check:agent'] };

    // Act
    const settings = parseSettings(raw, 'moneyguru-platform');

    // Assert
    expect(settings).toEqual({
      linearTeam: 'MG',
      baseBranch: 'main',
      worktreeDir: 'moneyguru-platform-worktrees',
      copyFiles: [],
      setupCommands: [],
      gates: ['pnpm check:agent'],
      maxFileLines: 1000,
    });
  });

  test('keeps the values that the repo sets', (): void => {
    // Arrange
    const raw = {
      linearTeam: 'MG',
      baseBranch: 'trunk',
      worktreeDir: 'mg-worktrees',
      copyFiles: ['.env'],
      setupCommands: ['pnpm install'],
      gates: ['pnpm lint', 'pnpm test'],
      maxFileLines: 500,
    };

    // Act
    const settings = parseSettings(raw, 'moneyguru-platform');

    // Assert
    expect(settings).toEqual(raw);
  });

  test('rejects a file without gates', (): void => {
    // Arrange
    const raw = { linearTeam: 'MG' };

    // Act
    const parse = (): unknown => parseSettings(raw, 'repo');

    // Assert
    expect(parse).toThrow(/gates/);
  });

  test('rejects an empty gate list', (): void => {
    // Arrange
    const raw = { linearTeam: 'MG', gates: [] };

    // Act
    const parse = (): unknown => parseSettings(raw, 'repo');

    // Assert
    expect(parse).toThrow(/gates/);
  });

  test('rejects a worktree folder name that leaves the parent folder', (): void => {
    // Arrange
    const raw = { linearTeam: 'MG', gates: ['pnpm test'], worktreeDir: '../elsewhere' };

    // Act
    const parse = (): unknown => parseSettings(raw, 'repo');

    // Assert
    expect(parse).toThrow(/worktreeDir/);
  });

  test('rejects a file to copy that is outside the repo', (): void => {
    // Arrange
    const raw = { linearTeam: 'MG', gates: ['pnpm test'], copyFiles: ['../secrets/.env'] };

    // Act
    const parse = (): unknown => parseSettings(raw, 'repo');

    // Assert
    expect(parse).toThrow(/copyFiles/);
  });

  test('rejects an unknown field, so that a typo does not pass silently', (): void => {
    // Arrange
    const raw = { linearTeam: 'MG', gates: ['pnpm test'], gate: ['pnpm lint'] };

    // Act
    const parse = (): unknown => parseSettings(raw, 'repo');

    // Assert
    expect(parse).toThrow(/gate/);
  });
});

describe('loadSettings', (): void => {
  let repo: string;

  beforeEach((): void => {
    repo = mkdtempSync(join(tmpdir(), 'shokunin-settings-'));
  });

  afterEach((): void => {
    rmSync(repo, { recursive: true, force: true });
  });

  test('returns null when the repo has no .shokunin.json', (): void => {
    // Act
    const settings = loadSettings(repo);

    // Assert
    expect(settings).toBeNull();
  });

  test('reads .shokunin.json from the repo root', (): void => {
    // Arrange
    writeFileSync(
      join(repo, '.shokunin.json'),
      JSON.stringify({ linearTeam: 'MG', gates: ['pnpm test'] }),
    );

    // Act
    const settings = loadSettings(repo);

    // Assert
    expect(settings?.linearTeam).toBe('MG');
  });

  test('names the file when its JSON is broken', (): void => {
    // Arrange
    writeFileSync(join(repo, '.shokunin.json'), '{ not json');

    // Act
    const load = (): unknown => loadSettings(repo);

    // Assert
    expect(load).toThrow(/\.shokunin\.json/);
  });
});

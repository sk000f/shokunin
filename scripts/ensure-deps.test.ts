import { execSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { SCRIPTS_DIR } from './lib/test-repo.ts';

let copy: string;

beforeEach((): void => {
  // A plugin installed from GitHub is a clone of the committed files only.
  copy = mkdtempSync(join(tmpdir(), 'shokunin-plugin-'));
  execSync(`git archive HEAD | tar -x -C "${copy}"`, { cwd: join(SCRIPTS_DIR, '..') });
  cpSync(SCRIPTS_DIR, join(copy, 'scripts'), { recursive: true });
});

afterEach((): void => {
  rmSync(copy, { recursive: true, force: true });
});

test('installs the runtime dependencies when the plugin has none', (): void => {
  // Act
  spawnSync('node', [join(copy, 'scripts', 'ensure-deps.ts')], { encoding: 'utf8' });

  // Assert
  expect(existsSync(join(copy, 'node_modules', 'zod'))).toBe(true);
}, 120_000);

test('does nothing when the dependencies are there', (): void => {
  // Act
  const run = spawnSync('node', [join(SCRIPTS_DIR, 'ensure-deps.ts')], { encoding: 'utf8' });

  // Assert
  expect([run.status, run.stderr]).toEqual([0, '']);
});

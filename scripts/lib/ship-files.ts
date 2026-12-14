// The files that /ship keeps in the worktree's own git folder, where they do
// not show in git status: the result of the last gate run, and the state of
// the /ship run that the Stop hook checks.

import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { gitOrThrow } from './git.ts';

const gateRecordSchema = z.object({
  passed: z.boolean(),
  // The git tree id of the working tree that the gates ran on.
  tree: z.string(),
  failed: z.string().nullable(),
});

export type GateRecord = z.infer<typeof gateRecordSchema>;

export const shipStatuses = ['running', 'blocked', 'ci-limit', 'no-ci'] as const;

const shipStateSchema = z.object({
  ticket: z.string(),
  status: z.enum(shipStatuses),
});

export type ShipState = z.infer<typeof shipStateSchema>;

function stateDir(cwd: string): string {
  return join(gitOrThrow(cwd, 'rev-parse', '--path-format=absolute', '--git-dir'), 'shokunin');
}

function readJson<T extends z.ZodType>(path: string, schema: T): z.infer<T> | null {
  return existsSync(path) ? schema.parse(JSON.parse(readFileSync(path, 'utf8'))) : null;
}

function writeJson(path: string, value: object): void {
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}

export const readGateRecord = (cwd: string): GateRecord | null =>
  readJson(join(stateDir(cwd), 'gates.json'), gateRecordSchema);

export const writeGateRecord = (cwd: string, record: GateRecord): void =>
  writeJson(join(stateDir(cwd), 'gates.json'), record);

export const readShipState = (cwd: string): ShipState | null =>
  readJson(join(stateDir(cwd), 'ship.json'), shipStateSchema);

export const writeShipState = (cwd: string, state: ShipState): void =>
  writeJson(join(stateDir(cwd), 'ship.json'), state);

// The folder for /ship's review files: the ticket, the Spec, the diff, and
// the PR body. It is in the git folder, so the files never get committed.
export function reviewDir(cwd: string): string {
  const path = join(stateDir(cwd), 'review');
  mkdirSync(path, { recursive: true });
  return path;
}

export const clearShipState = (cwd: string): void =>
  rmSync(join(stateDir(cwd), 'ship.json'), { force: true });

// The git tree id of the working tree, untracked files included, as if every
// change were committed. It uses a copy of the index, so the real index and
// the working tree do not change.
export function workingTreeId(cwd: string): string {
  const temp = mkdtempSync(join(tmpdir(), 'shokunin-index-'));
  try {
    const index = join(temp, 'index');
    const realIndex = gitOrThrow(cwd, 'rev-parse', '--path-format=absolute', '--git-path', 'index');
    if (existsSync(realIndex)) {
      copyFileSync(realIndex, index);
    }
    const env = { ...process.env, GIT_INDEX_FILE: index };
    const add = spawnSync('git', ['add', '-A'], { cwd, env, encoding: 'utf8' });
    if (add.status !== 0) {
      throw new Error(`git add -A failed:\n${add.stderr}`);
    }
    return spawnSync('git', ['write-tree'], { cwd, env, encoding: 'utf8' }).stdout.trim();
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

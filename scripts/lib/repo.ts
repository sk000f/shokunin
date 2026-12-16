// What shokunin needs to know about a repo, found from the repo itself: its
// base branch, its gate command, and its install command. No settings file.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { git } from './git.ts';

// A diff must not grow a file past this number of lines.
export const MAX_FILE_LINES = 1000;

// The scripts that /ship runs as its gate, in order of preference.
const GATE_SCRIPTS = ['check:agent', 'check'];

const LOCKFILE_MANAGERS: [string, string][] = [
  ['pnpm-lock.yaml', 'pnpm'],
  ['bun.lock', 'bun'],
  ['bun.lockb', 'bun'],
  ['yarn.lock', 'yarn'],
  ['package-lock.json', 'npm'],
];

const INSTALL: Record<string, string> = {
  pnpm: 'pnpm install --frozen-lockfile',
  bun: 'bun install --frozen-lockfile',
  yarn: 'yarn install --immutable',
  npm: 'npm ci',
};

const packageJsonSchema = z.object({
  packageManager: z.string().optional(),
  scripts: z.record(z.string(), z.string()).optional(),
});

type PackageJson = z.infer<typeof packageJsonSchema>;

function readPackageJson(root: string): PackageJson | null {
  const path = join(root, 'package.json');
  return existsSync(path) ? packageJsonSchema.parse(JSON.parse(readFileSync(path, 'utf8'))) : null;
}

function packageManager(root: string, pkg: PackageJson): string {
  const named = pkg.packageManager?.split('@')[0];
  if (named !== undefined && named in INSTALL) {
    return named;
  }
  return LOCKFILE_MANAGERS.find(([file]) => existsSync(join(root, file)))?.[1] ?? 'npm';
}

// The branch that origin/HEAD points at, which is the default branch on GitHub.
export function baseBranch(root: string): string {
  const head = git(root, 'symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD');
  return head === null ? 'main' : head.replace(/^origin\//, '');
}

export function gateCommand(root: string): string | null {
  const pkg = readPackageJson(root);
  const script = GATE_SCRIPTS.find((name) => pkg?.scripts?.[name] !== undefined);
  return pkg === null || script === undefined ? null : `${packageManager(root, pkg)} run ${script}`;
}

export function installCommand(root: string): string | null {
  const pkg = readPackageJson(root);
  return pkg === null ? null : (INSTALL[packageManager(root, pkg)] ?? null);
}

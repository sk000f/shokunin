// Runs the repo's gate commands in order, then the file-size check, and
// records the result for the Stop hook. /ship runs the gates only through
// this script. Usage: node run-gates.ts (in the worktree).

import { spawnSync } from 'node:child_process';
import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { git, gitOrThrow, repoRoot, runRaw } from './lib/git.ts';
import { oversizedFiles } from './lib/file-size.ts';
import type { FileChange } from './lib/file-size.ts';
import { loadSettings } from './lib/settings.ts';
import type { Settings } from './lib/settings.ts';
import { workingTreeId, writeGateRecord } from './lib/ship-files.ts';

const LOCKFILES = new Set([
  'pnpm-lock.yaml',
  'package-lock.json',
  'yarn.lock',
  'bun.lock',
  'bun.lockb',
  'Cargo.lock',
  'poetry.lock',
  'uv.lock',
  'go.sum',
]);

const FILE_SIZE_GATE = 'file-size check';

const countLines = (text: string): number =>
  text === '' ? 0 : text.split('\n').length - (text.endsWith('\n') ? 1 : 0);

const splitNul = (output: string | null): string[] => (output ?? '').split('\0').filter(Boolean);

function isGeneratedOrBinary(root: string, path: string, content: string): boolean {
  const attrs = git(root, 'check-attr', 'linguist-generated', 'diff', '--', path) ?? '';
  return (
    /linguist-generated: (set|true)/.test(attrs) ||
    /diff: unset/.test(attrs) ||
    content.slice(0, 8000).includes('\0')
  );
}

function changedFiles(root: string, settings: Settings): FileChange[] {
  const base = gitOrThrow(root, 'merge-base', 'HEAD', `origin/${settings.baseBranch}`);
  const paths = new Set([
    ...splitNul(git(root, 'diff', '--name-only', '--diff-filter=AMR', '-z', base)),
    ...splitNul(git(root, 'ls-files', '--others', '--exclude-standard', '-z')),
  ]);
  const changes: FileChange[] = [];
  for (const path of paths) {
    const name = path.split('/').at(-1) ?? path;
    // Submodules, symlinks, and deleted paths have no lines to count.
    if (!lstatSync(join(root, path), { throwIfNoEntry: false })?.isFile()) {
      continue;
    }
    const content = readFileSync(join(root, path), 'utf8');
    if (LOCKFILES.has(name) || isGeneratedOrBinary(root, path, content)) {
      continue;
    }
    const before = runRaw(root, 'git', 'cat-file', '-p', `${base}:${path}`);
    changes.push({
      path,
      before: before === null ? null : countLines(before),
      after: countLines(content),
    });
  }
  return changes;
}

function runGate(root: string, command: string): boolean {
  process.stdout.write(`\n$ ${command}\n`);
  return spawnSync('sh', ['-c', command], { cwd: root, stdio: 'inherit' }).status === 0;
}

function main(): number {
  const root = repoRoot(process.cwd());
  if (root === null) {
    throw new Error('run-gates must run inside a git repo.');
  }
  const settings = loadSettings(root);
  if (settings === null) {
    throw new Error(`No .shokunin.json in ${root}, so there are no gates to run.`);
  }
  let failed: string | null = null;
  for (const command of settings.gates) {
    if (!runGate(root, command)) {
      failed = command;
      break;
    }
  }
  if (failed === null) {
    process.stdout.write(`\n$ ${FILE_SIZE_GATE}\n`);
    const problems = oversizedFiles(changedFiles(root, settings), settings.maxFileLines);
    for (const problem of problems) {
      process.stdout.write(`${problem}\n`);
    }
    if (problems.length > 0) {
      failed = FILE_SIZE_GATE;
    }
  }
  // Gates such as a formatter can change files, so the tree id comes last.
  writeGateRecord(root, { passed: failed === null, tree: workingTreeId(root), failed });
  process.stdout.write(failed === null ? '\nAll gates passed.\n' : `\nGate failed: ${failed}\n`);
  return failed === null ? 0 : 1;
}

try {
  process.exitCode = main();
} catch (error) {
  process.stderr.write(`shokunin run-gates: ${(error as Error).message}\n`);
  process.exitCode = 2;
}

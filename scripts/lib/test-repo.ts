// Test helpers that make throwaway git repos and run hook scripts against them.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SCRIPTS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');

export interface TestRepo {
  // A folder that holds the clone, its bare origin, and anything next to it.
  root: string;
  dir: string;
  origin: string;
  git(...args: string[]): string;
  write(path: string, content: string): void;
  remove(): void;
}

export function makeRepo(options: { settings?: object; name?: string } = {}): TestRepo {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'shokunin-')));
  const origin = join(root, 'origin.git');
  const dir = join(root, options.name ?? 'repo');
  const run = (cwd: string, args: string[]): string =>
    execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  run(root, ['init', '--quiet', '--bare', '--initial-branch=main', origin]);
  run(root, ['clone', '--quiet', origin, dir]);
  run(dir, ['config', 'user.email', 'test@example.com']);
  run(dir, ['config', 'user.name', 'Test']);
  run(dir, ['config', 'commit.gpgsign', 'false']);
  run(dir, ['switch', '--quiet', '-c', 'main']);
  const repo: TestRepo = {
    root,
    dir,
    origin,
    git: (...args: string[]): string => run(dir, args),
    write: (path: string, content: string): void => {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), content);
    },
    remove: (): void => rmSync(root, { recursive: true, force: true }),
  };
  if (options.settings !== undefined) {
    repo.write('.shokunin.json', JSON.stringify(options.settings));
  }
  repo.write('README.md', 'test\n');
  repo.git('add', '-A');
  repo.git('commit', '--quiet', '-m', 'initial');
  repo.git('push', '--quiet', '-u', 'origin', 'main');
  return repo;
}

export interface HookRun {
  status: number | null;
  stdout: string;
  stderr: string;
}

export function runHook(script: string, input: object, env: NodeJS.ProcessEnv = {}): HookRun {
  const result = spawnSync('node', [join(SCRIPTS_DIR, script)], {
    input: JSON.stringify(input),
    encoding: 'utf8',
    env: { ...process.env, ...env },
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

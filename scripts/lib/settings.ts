import { existsSync, readFileSync } from 'node:fs';
import { basename, isAbsolute, join, normalize } from 'node:path';
import { z } from 'zod';

export const SETTINGS_FILE = '.shokunin.json';

const insideRepo = (path: string): boolean =>
  !isAbsolute(path) && !normalize(path).startsWith('..');

export const settingsSchema = z
  .strictObject({
    $schema: z.string().optional(),
    linearTeam: z.string().min(1).describe('Linear team key, for example "MG"'),
    baseBranch: z.string().min(1).default('main').describe('The branch that PRs target'),
    worktreeDir: z
      .string()
      .regex(/^[\w.-]+$/, 'must be one folder name next to the repo')
      .refine((name) => name !== '.' && name !== '..', 'must be one folder name next to the repo')
      .optional()
      .describe('Folder next to the repo that holds the worktrees. Default: <repo>-worktrees'),
    copyFiles: z
      .array(z.string().min(1).refine(insideRepo, 'must be a relative path inside the repo'))
      .default([])
      .describe('Files that git does not track, copied into each new worktree'),
    setupCommands: z
      .array(z.string().min(1))
      .default([])
      .describe('Commands run in order in each new worktree'),
    gates: z
      .array(z.string().min(1))
      .min(1)
      .describe('Gate commands run in order. One check:agent command is best'),
    maxFileLines: z
      .number()
      .int()
      .positive()
      .default(1000)
      .describe('A diff must not grow a file past this many lines'),
  })
  .describe('Shokunin settings for one repo');

export interface Settings {
  linearTeam: string;
  baseBranch: string;
  worktreeDir: string;
  copyFiles: string[];
  setupCommands: string[];
  gates: string[];
  maxFileLines: number;
}

export function parseSettings(raw: unknown, repoName: string): Settings {
  const result = settingsSchema.safeParse(raw);
  if (!result.success) {
    throw new Error(`${SETTINGS_FILE} is not valid:\n${z.prettifyError(result.error)}`);
  }
  const { $schema, ...settings } = result.data;
  return { ...settings, worktreeDir: settings.worktreeDir ?? `${repoName}-worktrees` };
}

export function loadSettings(repoRoot: string): Settings | null {
  const path = join(repoRoot, SETTINGS_FILE);
  if (!existsSync(path)) {
    return null;
  }
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new Error(`${SETTINGS_FILE} is not valid JSON: ${(error as Error).message}`, {
      cause: error,
    });
  }
  return parseSettings(raw, basename(repoRoot));
}

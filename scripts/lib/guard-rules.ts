// The rules of the PreToolUse guard. checkCommand returns the reason to block a
// shell command, or null to allow it. The guard is a net for agent mistakes,
// not a sandbox: it fails closed on what it cannot read, such as eval.

import { basename, resolve } from 'node:path';
import { parseShell } from './shell.ts';
import type { Command, Word } from './shell.ts';

export interface GitState {
  currentBranch(dir: string): string | null;
  // The upstream branch name, without the remote.
  upstreamBranch(dir: string): string | null;
  pushDefault(dir: string): string | null;
  gitAlias(dir: string, name: string): string | null;
  ghAlias(name: string): string | null;
}

export interface GuardContext {
  cwd: string;
  baseBranch: string;
  state: GitState;
}

// The working folder of a command. null means that the guard cannot know it.
type Dir = string | null;

const MAX_DEPTH = 5;

const REASON = {
  hook: 'Skipping the pre-commit hook is blocked. Fix what the hook reports, then commit again.',
  merge: 'Agents never merge. Leave the PR open for the user to merge.',
  force: 'Force pushes are blocked. Push new commits instead.',
  base: (base: string): string =>
    `Pushes to ${base} are blocked. Push your own branch and open a PR.`,
  all: 'Pushing every branch is blocked, because it includes the base branch. Push your own branch.',
  matching:
    'push.default is "matching", so a push without a branch name can push the base branch. Name the branch, for example `git push origin <branch>`.',
  dynamicRef:
    'The guard cannot tell where this push goes, because the branch name is a variable. Write the branch name literally.',
  dynamicProgram: (text: string): string =>
    `The guard cannot tell which program \`${text}\` runs. Write the program name literally.`,
  unknownDir:
    'The guard cannot tell which folder this git command runs in. Use a literal path with `cd` or `git -C`.',
  eval: 'The guard cannot inspect eval. Run the command directly.',
  depth: 'The command nests shells or aliases too deeply for the guard to inspect.',
  parse: (error: string): string =>
    `The guard cannot parse this command (${error}). Write it in a simpler form.`,
  alias: (name: string): string =>
    `The guard cannot resolve the git alias \`${name}\`, because it does not know the folder. Run the full git command.`,
};

const HOOK_ENV = new Set([
  'HUSKY',
  'HUSKY_SKIP_HOOKS',
  'SKIP',
  'LEFTHOOK',
  'LEFTHOOK_EXCLUDE',
  'GIT_CONFIG',
  'GIT_CONFIG_COUNT',
  'GIT_CONFIG_GLOBAL',
  'GIT_CONFIG_PARAMETERS',
  'GIT_CONFIG_SYSTEM',
]);

const ASSIGNMENT = /^([A-Za-z_][A-Za-z0-9_]*)=/;

// Shell words that come before the command they run, as in `if git push`.
const KEYWORDS = new Set(['!', '{', '}', 'if', 'then', 'else', 'elif', 'while', 'until', 'do']);

const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh']);
const PREFIX_COMMANDS = new Set(['command', 'exec', 'nohup', 'time', 'builtin', 'sudo']);
const DECLARATIONS = new Set(['export', 'declare', 'typeset', 'local', 'readonly']);

const GIT_COMMANDS = new Set(
  (
    'add am annotate apply archive bisect blame branch bundle cat-file check-ignore checkout ' +
    'cherry cherry-pick clean clone commit commit-tree config count-objects describe diff ' +
    'diff-files diff-index diff-tree difftool fetch for-each-ref format-patch fsck gc grep ' +
    'hash-object help init log ls-files ls-remote ls-tree maintenance merge merge-base ' +
    'mergetool mv name-rev notes prune pull push range-diff read-tree rebase reflog remote ' +
    'repack replace reset restore rev-list rev-parse revert rm shortlog show show-branch ' +
    'show-ref sparse-checkout stash status submodule switch symbolic-ref tag update-index ' +
    'update-ref var verify-commit version whatchanged worktree write-tree'
  ).split(' '),
);

const GH_COMMANDS = new Set(
  (
    'accessibility agent-task alias api attestation auth browse cache co codespace completion ' +
    'config copilot extension gist gpg-key help issue label org pr preview project release ' +
    'repo ruleset run search secret ssh-key status variable version workflow'
  ).split(' '),
);

export function checkCommand(source: string, context: GuardContext): string | null {
  return checkSource(source, context, context.cwd, 0);
}

function checkSource(
  source: string,
  context: GuardContext,
  cwd: Dir,
  depth: number,
): string | null {
  if (depth > MAX_DEPTH) {
    return REASON.depth;
  }
  const parsed = parseShell(source);
  if (!parsed.ok) {
    return REASON.parse(parsed.error);
  }
  let dir = cwd;
  for (const command of parsed.commands) {
    if (command.words[0]?.text === 'cd') {
      dir = changeDir(dir, command);
      continue;
    }
    const reason = checkWords(command.words, context, dir, depth);
    if (reason !== null) {
      return reason;
    }
  }
  return null;
}

function changeDir(dir: Dir, command: Command): Dir {
  const target = command.words[1];
  if (dir === null || target === undefined || target.dynamic || target.text === '-') {
    return null;
  }
  return target.text.startsWith('~') ? null : resolve(dir, target.text);
}

function checkWords(words: Word[], context: GuardContext, dir: Dir, depth: number): string | null {
  let i = 0;
  while (i < words.length && KEYWORDS.has((words[i] as Word).text)) {
    i += 1;
  }
  if (words[i]?.text === 'function') {
    i += words[i + 2]?.text === '{' ? 3 : 2;
  }
  while (i < words.length && ASSIGNMENT.test((words[i] as Word).text)) {
    if (setsHookEnv((words[i] as Word).text)) {
      return REASON.hook;
    }
    i += 1;
  }
  const [program, ...args] = words.slice(i);
  if (program === undefined) {
    return null;
  }
  if (program.dynamic) {
    return REASON.dynamicProgram(program.text);
  }
  const name = basename(program.text);
  const nested = (rest: Word[]): string | null => checkWords(rest, context, dir, depth + 1);

  if (name === 'eval') {
    return REASON.eval;
  }
  if (DECLARATIONS.has(name)) {
    return args.some((arg) => setsHookEnv(arg.text)) ? REASON.hook : null;
  }
  if (name === 'env') {
    return checkEnv(args, nested, (script) => checkScript(script, context, dir, depth));
  }
  if (PREFIX_COMMANDS.has(name)) {
    return nested(dropOptions(args, new Set(['-u', '-g', '-p'])));
  }
  if (name === 'nice') {
    return nested(dropOptions(args, new Set(['-n'])));
  }
  if (name === 'timeout') {
    return nested(dropOptions(args, new Set(['-s', '-k'])).slice(1));
  }
  if (name === 'xargs') {
    return nested(dropOptions(args, new Set(['-I', '-n', '-P', '-L', '-d', '-E', '-s', '-a'])));
  }
  if (SHELLS.has(name)) {
    return checkShell(args, context, dir, depth);
  }
  if (name === 'git') {
    return checkGit(args, context, dir, depth);
  }
  if (name === 'gh') {
    return checkGh(args, context, dir, depth);
  }
  return null;
}

function setsHookEnv(text: string): boolean {
  const name = ASSIGNMENT.exec(text)?.[1];
  return name !== undefined && (HOOK_ENV.has(name) || name.startsWith('GIT_CONFIG_KEY_'));
}

// Removes the leading options of a wrapper command, and the values of the
// options in `withValue`.
function dropOptions(args: Word[], withValue: Set<string>): Word[] {
  let i = 0;
  while (i < args.length && (args[i] as Word).text.startsWith('-')) {
    const text = (args[i] as Word).text;
    i += 1;
    if (text === '--') {
      break;
    }
    if (withValue.has(text)) {
      i += 1;
    }
  }
  return args.slice(i);
}

function checkEnv(
  args: Word[],
  nested: (rest: Word[]) => string | null,
  script: (source: Word | undefined) => string | null,
): string | null {
  let i = 0;
  while (i < args.length) {
    const text = (args[i] as Word).text;
    if (setsHookEnv(text)) {
      return REASON.hook;
    }
    if (text === '-S' || text === '--split-string') {
      return script(args[i + 1]);
    }
    if (text === '-u' || text === '-C') {
      i += 2;
    } else if (text.startsWith('-') || ASSIGNMENT.test(text)) {
      i += 1;
    } else {
      break;
    }
  }
  return nested(args.slice(i));
}

function checkShell(args: Word[], context: GuardContext, dir: Dir, depth: number): string | null {
  const flag = args.findIndex(
    (arg) => /^-[a-z]*c[a-z]*$/.test(arg.text) && !arg.text.startsWith('--'),
  );
  return flag === -1 ? null : checkScript(args[flag + 1], context, dir, depth);
}

// Checks a word that a shell runs as a script, as in bash -c or env -S.
function checkScript(
  script: Word | undefined,
  context: GuardContext,
  dir: Dir,
  depth: number,
): string | null {
  if (script === undefined) {
    return null;
  }
  if (script.dynamic) {
    return REASON.dynamicProgram(script.text);
  }
  return checkSource(script.text, context, dir, depth + 1);
}

const isNoVerify = (text: string): boolean => {
  const name = text.split('=')[0] as string;
  return name.startsWith('--no-v') && '--no-verify'.startsWith(name);
};

// True when `name` is `full` or an abbreviation of it that git accepts.
const abbreviates = (name: string, full: string, minLength: number): boolean =>
  name.length >= minLength && full.startsWith(name);

function checkGit(args: Word[], context: GuardContext, dir: Dir, depth: number): string | null {
  let i = 0;
  let gitDir = dir;
  while (i < args.length) {
    const arg = args[i] as Word;
    const value = args[i + 1];
    if (arg.text === '-C') {
      gitDir =
        gitDir === null || value === undefined || value.dynamic
          ? null
          : resolve(gitDir, value.text);
      i += 2;
    } else if (arg.text === '-c' || arg.text === '--config-env') {
      if (value === undefined || value.dynamic || setsHooksPath(value.text)) {
        return REASON.hook;
      }
      i += 2;
    } else if (arg.text.startsWith('--config-env=')) {
      if (setsHooksPath(arg.text.slice('--config-env='.length))) {
        return REASON.hook;
      }
      i += 1;
    } else if (/^--(git-dir|work-tree)$/.test(arg.text)) {
      gitDir = null;
      i += 2;
    } else if (/^--(git-dir|work-tree)=/.test(arg.text)) {
      gitDir = null;
      i += 1;
    } else if (/^--(namespace|exec-path|super-prefix|attr-source)$/.test(arg.text)) {
      i += 2;
    } else if (arg.text.startsWith('-')) {
      i += 1;
    } else {
      break;
    }
  }
  const sub = args[i];
  if (sub === undefined) {
    return null;
  }
  if (sub.dynamic) {
    return REASON.dynamicProgram(`git ${sub.text}`);
  }
  const subArgs = args.slice(i + 1);
  if (sub.text === 'commit') {
    return checkCommit(subArgs);
  }
  if (subArgs.some((arg) => isNoVerify(arg.text))) {
    return REASON.hook;
  }
  if (sub.text === 'config') {
    return checkConfig(subArgs);
  }
  if (sub.text === 'push') {
    return checkPush(subArgs, context, gitDir);
  }
  if (GIT_COMMANDS.has(sub.text)) {
    return null;
  }
  if (gitDir === null) {
    return REASON.alias(sub.text);
  }
  const alias = context.state.gitAlias(gitDir, sub.text);
  if (alias === null) {
    return null;
  }
  return expandAlias(alias, subArgs, 'git', context, gitDir, depth);
}

function expandAlias(
  alias: string,
  args: Word[],
  program: 'git' | 'gh',
  context: GuardContext,
  dir: Dir,
  depth: number,
): string | null {
  const quoted = args.map((arg) => `'${arg.text.replaceAll("'", `'\\''`)}'`).join(' ');
  const source = alias.startsWith('!')
    ? `${alias.slice(1)} ${quoted}`
    : `${program} ${alias} ${quoted}`;
  return checkSource(source, context, dir, depth + 1);
}

const setsHooksPath = (keyValue: string): boolean =>
  keyValue.toLowerCase().startsWith('core.hookspath');

const COMMIT_LONG_WITH_VALUE = new Set([
  '--message',
  '--file',
  '--reuse-message',
  '--reedit-message',
  '--template',
  '--author',
  '--date',
  '--fixup',
  '--squash',
  '--cleanup',
  '--trailer',
  '--pathspec-from-file',
]);

function checkCommit(args: Word[]): string | null {
  for (let i = 0; i < args.length; i += 1) {
    const text = (args[i] as Word).text;
    if (text === '--') {
      return null;
    }
    if (text.startsWith('--')) {
      if (isNoVerify(text)) {
        return REASON.hook;
      }
      if (COMMIT_LONG_WITH_VALUE.has(text)) {
        i += 1;
      }
    } else if (text.startsWith('-') && text.length > 1) {
      for (const [index, flag] of [...text.slice(1)].entries()) {
        if (flag === 'n') {
          return REASON.hook;
        }
        if ('mFcCt'.includes(flag)) {
          // The option's value is the rest of the word, or the next word.
          if (index === text.length - 2) {
            i += 1;
          }
          break;
        }
        if ('uS'.includes(flag)) {
          break;
        }
      }
    }
  }
  return null;
}

function checkConfig(args: Word[]): string | null {
  const key = args.findIndex((arg) => arg.text.toLowerCase() === 'core.hookspath');
  const value = args[key + 1];
  if (key !== -1 && value !== undefined && !value.text.startsWith('-')) {
    return REASON.hook;
  }
  return null;
}

const PUSH_LONG_WITH_VALUE = new Set(['--repo', '--push-option', '--receive-pack', '--exec']);

function checkPush(args: Word[], context: GuardContext, dir: Dir): string | null {
  const positionals: Word[] = [];
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] as Word;
    const name = arg.text.split('=')[0] as string;
    if (arg.text === '--') {
      positionals.push(...args.slice(i + 1));
      break;
    }
    if (name.startsWith('--')) {
      if (
        ['--force', '--force-with-lease', '--force-if-includes'].some((full) =>
          abbreviates(name, full, 5),
        )
      ) {
        return REASON.force;
      }
      if (abbreviates(name, '--mirror', 4)) {
        return REASON.force;
      }
      if (abbreviates(name, '--all', 4) || abbreviates(name, '--branches', 4)) {
        return REASON.all;
      }
      if (PUSH_LONG_WITH_VALUE.has(name) && !arg.text.includes('=')) {
        i += 1;
      }
    } else if (name.startsWith('-') && name.length > 1) {
      for (const [index, flag] of [...name.slice(1)].entries()) {
        if (flag === 'f') {
          return REASON.force;
        }
        if (flag === 'o') {
          if (index === name.length - 2) {
            i += 1;
          }
          break;
        }
      }
    } else {
      positionals.push(arg);
    }
  }
  const refspecs = positionals.slice(1);
  return refspecs.length === 0
    ? checkConfiguredPush(context, dir)
    : checkRefspecs(refspecs, context, dir);
}

const isProtected = (branch: string, context: GuardContext): boolean =>
  branch === 'main' || branch === context.baseBranch;

// A push without a refspec goes where the git configuration says.
function checkConfiguredPush(context: GuardContext, dir: Dir): string | null {
  if (dir === null) {
    return REASON.unknownDir;
  }
  if (context.state.pushDefault(dir) === 'matching') {
    return REASON.matching;
  }
  const branch = context.state.currentBranch(dir);
  if (branch === null) {
    return null;
  }
  const upstream = context.state.upstreamBranch(dir);
  if (isProtected(branch, context) || (upstream !== null && isProtected(upstream, context))) {
    return REASON.base(context.baseBranch);
  }
  return null;
}

function checkRefspecs(refspecs: Word[], context: GuardContext, dir: Dir): string | null {
  for (const refspec of refspecs) {
    if (refspec.dynamic) {
      return REASON.dynamicRef;
    }
    if (refspec.text.startsWith('+')) {
      return REASON.force;
    }
    const colon = refspec.text.indexOf(':');
    let target = colon === -1 ? refspec.text : refspec.text.slice(colon + 1);
    if (target === '') {
      target = refspec.text.slice(0, colon);
    }
    if (target === 'HEAD') {
      if (dir === null) {
        return REASON.unknownDir;
      }
      target = context.state.currentBranch(dir) ?? '';
    }
    if (isProtected(target.replace(/^refs\/heads\//, ''), context)) {
      return REASON.base(context.baseBranch);
    }
  }
  return null;
}

const GH_MERGE_PATH = /\/merges?(\/|\?|$)/;
const GH_MERGE_MUTATION = /mergePullRequest|enablePullRequestAutoMerge|mergeBranch/;
const GH_FIELD_FLAGS = new Set(['-f', '-F', '--field', '--raw-field', '--input']);

// gh api sends GET unless a method is given, or fields make it a POST.
function ghApiMethod(args: Word[]): string {
  for (const [index, arg] of args.entries()) {
    const attached = /^(?:-X|--method=)(.+)$/.exec(arg.text);
    if (attached !== null) {
      return (attached[1] as string).toUpperCase();
    }
    if (arg.text === '-X' || arg.text === '--method') {
      return (args[index + 1]?.text ?? 'GET').toUpperCase();
    }
  }
  return args.some((arg) => GH_FIELD_FLAGS.has(arg.text.split('=')[0] as string)) ? 'POST' : 'GET';
}

function checkGh(args: Word[], context: GuardContext, dir: Dir, depth: number): string | null {
  const [command, ...rest] = args;
  if (command === undefined) {
    return null;
  }
  if (command.dynamic) {
    return REASON.dynamicProgram(`gh ${command.text}`);
  }
  if (command.text === 'pr') {
    const sub = dropOptions(rest, new Set(['-R', '--repo']))[0];
    return sub?.text === 'merge' ? REASON.merge : null;
  }
  if (command.text === 'api') {
    const mergesPath =
      rest.some((arg) => GH_MERGE_PATH.test(arg.text)) && ghApiMethod(rest) !== 'GET';
    return mergesPath || rest.some((arg) => GH_MERGE_MUTATION.test(arg.text)) ? REASON.merge : null;
  }
  if (GH_COMMANDS.has(command.text) || command.text.startsWith('-')) {
    return null;
  }
  const alias = context.state.ghAlias(command.text);
  return alias === null ? null : expandAlias(alias, rest, 'gh', context, dir, depth);
}

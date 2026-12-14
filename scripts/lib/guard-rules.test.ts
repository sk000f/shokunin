import { describe, expect, test } from 'vitest';
import { checkCommand } from './guard-rules.ts';
import type { GitState, GuardContext } from './guard-rules.ts';

interface FakeRepo {
  branch?: string | null;
  upstream?: string | null;
  pushDefault?: string | null;
}

const fakeState = (
  repos: Record<string, FakeRepo>,
  gitAliases: Record<string, string> = {},
  ghAliases: Record<string, string> = {},
): GitState => ({
  currentBranch: (dir: string): string | null => repos[dir]?.branch ?? null,
  upstreamBranch: (dir: string): string | null => repos[dir]?.upstream ?? null,
  pushDefault: (dir: string): string | null => repos[dir]?.pushDefault ?? null,
  gitAlias: (_dir: string, name: string): string | null => gitAliases[name] ?? null,
  ghAlias: (name: string): string | null => ghAliases[name] ?? null,
});

const onFeature: GuardContext = {
  cwd: '/repo',
  baseBranch: 'main',
  state: fakeState({
    '/repo': { branch: 'mg-231-fix', upstream: 'mg-231-fix' },
    '/other': { branch: 'main', upstream: 'main' },
  }),
};

const withState = (state: GitState, baseBranch = 'main'): GuardContext => ({
  cwd: '/repo',
  baseBranch,
  state,
});

describe('checkCommand blocks a way to skip the pre-commit hook', (): void => {
  test.each([
    'git commit --no-verify -m done',
    'git commit -nm done',
    'git commit -am done -n',
    'git commit --no-veri -m done',
    'git merge --no-verify feature',
    'git push --no-verify -u origin mg-231-fix',
    'git -c core.hooksPath=/dev/null commit -m done',
    'git -c core.hookspath=/dev/null commit -m done',
    'git --config-env=core.hooksPath=HOOKS commit -m done',
    'git config core.hooksPath /tmp/none',
    'git config set core.hooksPath /tmp/none',
    'HUSKY=0 git commit -m done',
    'SKIP=lint git commit -m done',
    'LEFTHOOK=0 git commit -m done',
    'GIT_CONFIG_PARAMETERS="core.hooksPath=x" git commit -m done',
    'export HUSKY=0',
    'env HUSKY=0 git commit -m done',
  ])('%s', (command: string): void => {
    // Act
    const reason = checkCommand(command, onFeature);

    // Assert
    expect(reason).not.toBeNull();
  });
});

describe('checkCommand blocks a merge', (): void => {
  test.each([
    'gh pr merge 12 --squash',
    'gh pr merge -R owner/repo 12',
    'gh api -X PUT repos/owner/repo/pulls/12/merge',
    'gh api --method=PUT repos/owner/repo/pulls/12/merge',
    'gh api repos/owner/repo/pulls/12/merge -f merge_method=squash',
    'gh api graphql -f query="mutation { mergePullRequest(input: {}) { clientMutationId } }"',
  ])('%s', (command: string): void => {
    // Act
    const reason = checkCommand(command, onFeature);

    // Assert
    expect(reason).not.toBeNull();
  });
});

describe('checkCommand blocks a push to the base branch or a force push', (): void => {
  test.each([
    'git push origin main',
    'git push origin HEAD:main',
    'git push origin mg-231-fix:refs/heads/main',
    'git push origin :main',
    'git push --delete origin main',
    'git push --force origin mg-231-fix',
    'git push -f origin mg-231-fix',
    'git push -uf origin mg-231-fix',
    'git push --force-with-lease origin mg-231-fix',
    'git push --force-with-lease=mg-231-fix:abc123 origin mg-231-fix',
    'git push --force-if-includes origin mg-231-fix',
    'git push --forc origin mg-231-fix',
    'git push origin +mg-231-fix',
    'git push --mirror',
    'git push --all origin',
    'git push origin "$BRANCH"',
    'cd /other && git push',
    'git -C /other push',
  ])('%s', (command: string): void => {
    // Act
    const reason = checkCommand(command, onFeature);

    // Assert
    expect(reason).not.toBeNull();
  });

  test('a bare push while on the base branch', (): void => {
    // Arrange
    const context = withState(fakeState({ '/repo': { branch: 'main', upstream: 'main' } }));

    // Act
    const reason = checkCommand('git push', context);

    // Assert
    expect(reason).not.toBeNull();
  });

  test('a push of HEAD while on the base branch', (): void => {
    // Arrange
    const context = withState(fakeState({ '/repo': { branch: 'main' } }));

    // Act
    const reason = checkCommand('git push origin HEAD', context);

    // Assert
    expect(reason).not.toBeNull();
  });

  test('a bare push from a branch whose upstream is the base branch', (): void => {
    // Arrange
    const context = withState(fakeState({ '/repo': { branch: 'mg-231-fix', upstream: 'main' } }));

    // Act
    const reason = checkCommand('git push', context);

    // Assert
    expect(reason).not.toBeNull();
  });

  test('a bare push when push.default is matching', (): void => {
    // Arrange
    const context = withState(
      fakeState({ '/repo': { branch: 'mg-231-fix', pushDefault: 'matching' } }),
    );

    // Act
    const reason = checkCommand('git push origin', context);

    // Assert
    expect(reason).not.toBeNull();
  });

  test('a push to a base branch that is not main', (): void => {
    // Arrange
    const context = withState(fakeState({ '/repo': { branch: 'mg-231-fix' } }), 'trunk');

    // Act
    const reason = checkCommand('git push origin trunk', context);

    // Assert
    expect(reason).not.toBeNull();
  });
});

describe('checkCommand looks inside wrappers', (): void => {
  test.each([
    'bash -c "git push --force"',
    "sh -lc 'git commit -n -m done'",
    'echo $(git push --force)',
    'command git push -f origin mg-231-fix',
    'nohup git push --force origin mg-231-fix',
    'timeout 60 git push -f origin mg-231-fix',
    'xargs git push -f origin',
    'env -S "git push --force origin mg-231-fix"',
    'git status && (git push --force)',
    'if true; then git push origin main; fi',
    'for b in a; do git push --force; done',
    'while true; do git commit --no-verify -m x; done',
    '! git push -f',
    '{ git push -f; }',
    'f() { git push -f; }; f',
    'function f { git push -f; }',
    'cat > notes.md <<EOF\n$(git push -f)\nEOF',
  ])('%s', (command: string): void => {
    // Act
    const reason = checkCommand(command, onFeature);

    // Assert
    expect(reason).not.toBeNull();
  });

  test('a git alias that force pushes', (): void => {
    // Arrange
    const context = withState(
      fakeState({ '/repo': { branch: 'mg-231-fix' } }, { yolo: 'push --force' }),
    );

    // Act
    const reason = checkCommand('git yolo origin mg-231-fix', context);

    // Assert
    expect(reason).not.toBeNull();
  });

  test('a git shell alias that skips the hook', (): void => {
    // Arrange
    const context = withState(
      fakeState({ '/repo': { branch: 'mg-231-fix' } }, { ci: '!git commit --no-verify' }),
    );

    // Act
    const reason = checkCommand('git ci -m done', context);

    // Assert
    expect(reason).not.toBeNull();
  });

  test('a gh alias that merges', (): void => {
    // Arrange
    const context = withState(
      fakeState({ '/repo': { branch: 'mg-231-fix' } }, {}, { pm: 'pr merge' }),
    );

    // Act
    const reason = checkCommand('gh pm 12', context);

    // Assert
    expect(reason).not.toBeNull();
  });
});

describe('checkCommand fails closed', (): void => {
  test.each([
    'eval "git push"',
    '$GIT push origin mg-231-fix',
    'git commit -m "unclosed',
    'cd "$DIR" && git push',
  ])('%s', (command: string): void => {
    // Act
    const reason = checkCommand(command, onFeature);

    // Assert
    expect(reason).not.toBeNull();
  });
});

describe('checkCommand allows normal work', (): void => {
  test.each([
    'git status && pnpm test',
    'git commit -m "we never use --no-verify"',
    'git commit -m -n',
    "git commit -F - <<'EOF'\nfix: skip nothing, no --no-verify\nEOF",
    'git push -u origin mg-231-fix',
    'git push origin HEAD',
    'git push',
    'git push --follow-tags origin mg-231-fix',
    'git push origin feature-main',
    'git config --get core.hooksPath',
    'git config core.hooksPath',
    'git fetch origin main',
    'git switch -c mg-231-fix origin/main',
    'git merge origin/main',
    'git log --oneline -5',
    'git some-unknown-command',
    'gh pr create --base main --title "fix: a thing"',
    'gh pr view 12 --json mergeable,mergeStateStatus',
    'gh pr checks 12 --watch',
    'gh api repos/owner/repo/pulls/12',
    'gh api repos/owner/repo/pulls/12/merge',
    "git commit -m \"$(cat <<'EOF'\nfix: don't block (the guard\n\nCo-Authored-By: A <a@b.c>\nEOF\n)\"",
    "gh pr create --title t --body \"$(cat <<'EOF'\n## Why\nIt's 1) here\nEOF\n)\"",
    'for f in a b; do echo $f; done',
    'echo $((1 + 2))',
  ])('%s', (command: string): void => {
    // Act
    const reason = checkCommand(command, onFeature);

    // Assert
    expect(reason).toBeNull();
  });
});

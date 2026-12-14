import { describe, expect, test } from 'vitest';
import { parseShell } from './shell.ts';

const texts = (source: string): string[][] => {
  const parsed = parseShell(source);
  if (!parsed.ok) {
    throw new Error(parsed.error);
  }
  return parsed.commands.map((command) => command.words.map((word) => word.text));
};

describe('parseShell', (): void => {
  test('splits a simple command into words', (): void => {
    // Act
    const commands = texts('git commit -m done');

    // Assert
    expect(commands).toEqual([['git', 'commit', '-m', 'done']]);
  });

  test('splits chained commands on every operator', (): void => {
    // Act
    const commands = texts('a && b || c; d | e & f\ng');

    // Assert
    expect(commands).toEqual([['a'], ['b'], ['c'], ['d'], ['e'], ['f'], ['g']]);
  });

  test('removes quotes and keeps quoted operators inside one word', (): void => {
    // Act
    const commands = texts(`git commit -m "a && b" -m 'c; d' -m e\\ f`);

    // Assert
    expect(commands).toEqual([['git', 'commit', '-m', 'a && b', '-m', 'c; d', '-m', 'e f']]);
  });

  test('treats the inside of a subshell as commands', (): void => {
    // Act
    const commands = texts('(cd app && git push)');

    // Assert
    expect(commands).toEqual([
      ['cd', 'app'],
      ['git', 'push'],
    ]);
  });

  test('returns the commands inside a command substitution', (): void => {
    // Act
    const commands = texts('echo "$(git push --force)" `gh pr merge`');

    // Assert
    expect(commands).toEqual([
      ['git', 'push', '--force'],
      ['gh', 'pr', 'merge'],
      ['echo', '$(git push --force)', '`gh pr merge`'],
    ]);
  });

  test('marks a word with an expansion as dynamic', (): void => {
    // Act
    const parsed = parseShell('git push origin "$BRANCH" main');

    // Assert
    expect(parsed.ok && parsed.commands[0]?.words.map((word) => word.dynamic)).toEqual([
      false,
      false,
      false,
      true,
      false,
    ]);
  });

  test('does not expand inside single quotes', (): void => {
    // Act
    const parsed = parseShell("echo '$HOME'");

    // Assert
    expect(parsed.ok && parsed.commands[0]?.words[1]).toEqual({ text: '$HOME', dynamic: false });
  });

  test('drops redirections and their targets', (): void => {
    // Act
    const commands = texts('git push > out.txt 2>&1 2>/dev/null < in &> all');

    // Assert
    expect(commands).toEqual([['git', 'push']]);
  });

  test('skips the body of a heredoc', (): void => {
    // Act
    const commands = texts("git commit -F - <<'EOF'\nfix: no --no-verify here\nEOF\ngit status");

    // Assert
    expect(commands).toEqual([
      ['git', 'commit', '-F', '-'],
      ['git', 'status'],
    ]);
  });

  test('skips the body of an indented heredoc', (): void => {
    // Act
    const commands = texts('cat <<-END\n\tgit push --force\n\tEND\necho done');

    // Assert
    expect(commands).toEqual([['cat'], ['echo', 'done']]);
  });

  test('skips comments', (): void => {
    // Act
    const commands = texts('git status # then git push --force');

    // Assert
    expect(commands).toEqual([['git', 'status']]);
  });

  test('keeps a hash that is inside a word', (): void => {
    // Act
    const commands = texts('echo a#b');

    // Assert
    expect(commands).toEqual([['echo', 'a#b']]);
  });

  test('reads a heredoc inside a command substitution', (): void => {
    // Act
    const commands = texts(
      "git commit -m \"$(cat <<'EOF'\nfix: don't stop (yet\nEOF\n)\" && git status",
    );

    // Assert
    expect(commands).toEqual([
      ['cat'],
      ['git', 'commit', '-m', "$(cat <<'EOF'\nfix: don't stop (yet\nEOF\n)"],
      ['git', 'status'],
    ]);
  });

  test('ends a command substitution at its own closing parenthesis', (): void => {
    // Act
    const commands = texts('echo "$(echo a) $(echo b)"');

    // Assert
    expect(commands).toEqual([
      ['echo', 'a'],
      ['echo', 'b'],
      ['echo', '$(echo a) $(echo b)'],
    ]);
  });

  test('returns the substitutions in an unquoted heredoc body', (): void => {
    // Act
    const commands = texts('cat > notes.md <<EOF\nsee $(git push -f) and $HOME\nEOF');

    // Assert
    expect(commands).toEqual([['cat'], ['git', 'push', '-f']]);
  });

  test('ignores the substitutions in a quoted heredoc body', (): void => {
    // Act
    const commands = texts("cat <<'EOF'\nsee $(git push -f)\nEOF");

    // Assert
    expect(commands).toEqual([['cat']]);
  });

  test('fails on an unclosed quote', (): void => {
    // Act
    const parsed = parseShell('git commit -m "oops');

    // Assert
    expect(parsed.ok).toBe(false);
  });

  test('fails on an unclosed command substitution', (): void => {
    // Act
    const parsed = parseShell('echo $(git push');

    // Assert
    expect(parsed.ok).toBe(false);
  });
});

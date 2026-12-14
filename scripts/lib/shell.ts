// A small parser for the shell commands that agents run. It finds every simple
// command, including those inside subshells and command substitutions, so that
// the guard can inspect each one. It does not run or expand anything: a word
// that holds an expansion is marked dynamic, because its value is unknown.

export interface Word {
  text: string;
  dynamic: boolean;
}

export interface Command {
  words: Word[];
}

export type ParseResult = { ok: true; commands: Command[] } | { ok: false; error: string };

class ParseError extends Error {}

const VARIABLE_START = /[A-Za-z_0-9@*#?$!-]/;
const VARIABLE_NAME = /[A-Za-z_0-9]/;

export function parseShell(source: string): ParseResult {
  try {
    const commands: Command[] = [];
    new Scanner(source, commands).run();
    return { ok: true, commands };
  } catch (error) {
    if (error instanceof ParseError) {
      return { ok: false, error: error.message };
    }
    throw error;
  }
}

class Scanner {
  private pos = 0;
  private words: Word[] = [];
  private text = '';
  private dynamic = false;
  private started = false;
  private dropNextWord = false;
  private heredocs: { delimiter: string; stripTabs: boolean; expands: boolean }[] = [];
  private depth = 0;
  private stopped = false;

  private readonly src: string;
  // Where this scanner's commands go, and where the commands of its
  // substitutions go. They differ only for the body of a heredoc.
  private readonly out: Command[];
  private readonly substitutions: Command[];
  // A nested scanner reads one command substitution, and stops at its ).
  private readonly nested: boolean;

  constructor(
    src: string,
    out: Command[],
    options: { start?: number; nested?: boolean; substitutions?: Command[] } = {},
  ) {
    this.src = src;
    this.out = out;
    this.pos = options.start ?? 0;
    this.nested = options.nested ?? false;
    this.substitutions = options.substitutions ?? out;
  }

  // Returns the position where the scanner stopped.
  run(): number {
    while (this.pos < this.src.length && !this.stopped) {
      this.step();
    }
    this.endCommand();
    if (this.nested && !this.stopped) {
      throw new ParseError('unclosed (');
    }
    return this.pos;
  }

  private step(): void {
    const c = this.src[this.pos] as string;
    const next = this.src[this.pos + 1];
    if (c === ' ' || c === '\t') {
      this.endWord();
      this.pos += 1;
    } else if (c === '\n') {
      this.endCommand();
      this.pos += 1;
      this.skipHeredocBodies();
    } else if (c === '#' && !this.started) {
      const end = this.src.indexOf('\n', this.pos);
      this.pos = end === -1 ? this.src.length : end;
    } else if (c === '\\') {
      if (next !== '\n') {
        this.append(next ?? '');
      }
      this.pos += 2;
    } else if (c === "'") {
      this.append(this.until("'", this.pos + 1));
    } else if (c === '$' && next === "'") {
      this.append(this.ansiQuoted());
    } else if (c === '"') {
      this.doubleQuoted();
    } else if (c === '`') {
      this.backtick();
    } else if (c === '$') {
      this.dollar();
    } else if (c === '&') {
      this.ampersand(next);
    } else if (c === '|' || c === ';') {
      this.endCommand();
      this.pos += next === c || (c === '|' && next === '&') ? 2 : 1;
    } else if (c === '(') {
      this.endCommand();
      this.depth += 1;
      this.pos += 1;
    } else if (c === ')') {
      this.endCommand();
      if (this.nested && this.depth === 0) {
        this.stopped = true;
        return;
      }
      this.depth = Math.max(0, this.depth - 1);
      this.pos += 1;
    } else if (c === '<' || c === '>') {
      this.redirect(c, next);
    } else {
      this.append(c);
      this.pos += 1;
    }
  }

  private append(text: string, dynamic = false): void {
    this.text += text;
    this.dynamic ||= dynamic;
    this.started = true;
  }

  private endWord(): void {
    if (this.started) {
      if (this.dropNextWord) {
        this.dropNextWord = false;
      } else {
        this.words.push({ text: this.text, dynamic: this.dynamic });
      }
    }
    this.text = '';
    this.dynamic = false;
    this.started = false;
  }

  private endCommand(): void {
    this.endWord();
    if (this.words.length > 0) {
      this.out.push({ words: this.words });
    }
    this.words = [];
  }

  // Returns the text between pos and the next `close`, and moves past it.
  private until(close: string, from: number): string {
    const end = this.src.indexOf(close, from);
    if (end === -1) {
      throw new ParseError(`unclosed ${close}`);
    }
    this.pos = end + 1;
    return this.src.slice(from, end);
  }

  private ansiQuoted(): string {
    let i = this.pos + 2;
    let text = '';
    while (i < this.src.length && this.src[i] !== "'") {
      if (this.src[i] === '\\') {
        i += 1;
      }
      text += this.src[i] ?? '';
      i += 1;
    }
    if (i >= this.src.length) {
      throw new ParseError("unclosed $'");
    }
    this.pos = i + 1;
    return text;
  }

  private doubleQuoted(): void {
    this.pos += 1;
    this.started = true;
    while (this.pos < this.src.length) {
      const c = this.src[this.pos] as string;
      const next = this.src[this.pos + 1];
      if (c === '"') {
        this.pos += 1;
        return;
      }
      if (c === '\\' && next !== undefined && '$`"\\\n'.includes(next)) {
        this.append(next === '\n' ? '' : next);
        this.pos += 2;
      } else if (c === '`') {
        this.backtick();
      } else if (c === '$') {
        this.dollar();
      } else {
        this.append(c);
        this.pos += 1;
      }
    }
    throw new ParseError('unclosed "');
  }

  private backtick(): void {
    let i = this.pos + 1;
    while (i < this.src.length && this.src[i] !== '`') {
      i += this.src[i] === '\\' ? 2 : 1;
    }
    if (i >= this.src.length) {
      throw new ParseError('unclosed `');
    }
    const inner = this.src.slice(this.pos + 1, i);
    this.substitute(inner);
    this.append(`\`${inner}\``, true);
    this.pos = i + 1;
  }

  private dollar(): void {
    const next = this.src[this.pos + 1];
    if (next === '(' && this.src[this.pos + 2] === '(') {
      // $(( )) is arithmetic, not a command.
      const close = closingParen(this.src, this.pos + 1);
      this.append(this.src.slice(this.pos, close + 1), true);
      this.pos = close + 1;
    } else if (next === '(') {
      const close = this.substituteFrom(this.pos + 2);
      this.append(this.src.slice(this.pos, close + 1), true);
      this.pos = close + 1;
    } else if (next === '{') {
      this.append(`\${${this.until('}', this.pos + 2)}}`, true);
    } else if (next !== undefined && VARIABLE_START.test(next)) {
      let end = this.pos + 2;
      if (VARIABLE_NAME.test(next)) {
        while (end < this.src.length && VARIABLE_NAME.test(this.src[end] as string)) {
          end += 1;
        }
      }
      this.append(this.src.slice(this.pos, end), true);
      this.pos = end;
    } else {
      this.append('$');
      this.pos += 1;
    }
  }

  private substitute(inner: string): void {
    new Scanner(inner, this.substitutions).run();
  }

  // Reads the commands of a substitution that starts at `start`, and returns
  // the position of its closing parenthesis.
  private substituteFrom(start: number): number {
    return new Scanner(this.src, this.substitutions, { start, nested: true }).run();
  }

  private ampersand(next: string | undefined): void {
    if (next === '>') {
      this.endWord();
      this.pos += 1;
      this.redirect('>', this.src[this.pos + 1]);
    } else {
      this.endCommand();
      this.pos += next === '&' ? 2 : 1;
    }
  }

  private redirect(c: string, next: string | undefined): void {
    // A file descriptor number before the operator, as in 2>, is not a word.
    if (this.started && !this.dynamic && /^\d+$/.test(this.text)) {
      this.text = '';
      this.started = false;
    }
    this.endWord();
    if (next === '(') {
      const close = this.substituteFrom(this.pos + 2);
      this.append(this.src.slice(this.pos, close + 1), true);
      this.pos = close + 1;
      return;
    }
    if (c === '<' && next === '<') {
      if (this.src[this.pos + 2] === '<') {
        this.pos += 3;
        this.dropNextWord = true;
      } else {
        this.heredoc();
      }
      return;
    }
    this.pos += 1;
    while (this.src[this.pos] === '>' || this.src[this.pos] === '|') {
      this.pos += 1;
    }
    if (this.src[this.pos] === '&') {
      this.pos += 1;
      const fd = /^(\d+|-)/.exec(this.src.slice(this.pos));
      if (fd) {
        this.pos += fd[0].length;
        return;
      }
    }
    this.dropNextWord = true;
  }

  private heredoc(): void {
    this.pos += 2;
    const stripTabs = this.src[this.pos] === '-';
    if (stripTabs) {
      this.pos += 1;
    }
    while (this.src[this.pos] === ' ' || this.src[this.pos] === '\t') {
      this.pos += 1;
    }
    const word = new Scanner(this.src.slice(this.pos), []).firstWord();
    // The shell expands the body of a heredoc whose delimiter is not quoted.
    const expands = !/['"\\]/.test(this.src.slice(this.pos, this.pos + word.length));
    this.pos += word.length;
    this.heredocs.push({ delimiter: word.text, stripTabs, expands });
  }

  // Reads one word from the start of src, and returns its text and the number
  // of source characters that it used.
  private firstWord(): { text: string; length: number } {
    while (this.pos < this.src.length && !/[\s;&|<>()]/.test(this.src[this.pos] as string)) {
      this.step();
    }
    return { text: this.text, length: this.pos };
  }

  private skipHeredocBodies(): void {
    for (const { delimiter, stripTabs, expands } of this.heredocs) {
      while (this.pos < this.src.length) {
        const end = this.src.indexOf('\n', this.pos);
        const lineEnd = end === -1 ? this.src.length : end;
        const line = this.src.slice(this.pos, lineEnd);
        this.pos = lineEnd + 1;
        if ((stripTabs ? line.replace(/^\t+/, '') : line) === delimiter) {
          break;
        }
        if (expands) {
          const quoted = `"${line.replaceAll('"', '\\"')}"`;
          new Scanner(quoted, [], { substitutions: this.substitutions }).run();
        }
      }
    }
    this.heredocs = [];
  }
}

// Returns the index of the parenthesis that closes the one at `open`.
function closingParen(src: string, open: number): number {
  let depth = 0;
  let i = open;
  while (i < src.length) {
    const c = src[i];
    if (c === '\\') {
      i += 2;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      const end = src.indexOf(c, i + 1);
      if (end === -1) {
        break;
      }
      i = end + 1;
      continue;
    }
    if (c === '(') {
      depth += 1;
    } else if (c === ')') {
      depth -= 1;
      if (depth === 0) {
        return i;
      }
    }
    i += 1;
  }
  throw new ParseError('unclosed (');
}

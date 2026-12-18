import { Readable } from 'node:stream';
import { UsageError } from './errors.ts';

/** Where `pos` reads a password from: stdin, which is a TTY when a person sits at it. */
export interface PasswordInput extends NodeJS.ReadableStream {
  readonly isTTY?: boolean;
  setRawMode?(mode: boolean): unknown;
}

/** A stdin that holds `text` as its one line, as a recipe step's `stdin` is typed in. */
export const typedIn = (text: string): PasswordInput => Readable.from([`${text}\n`]);

const ENTER = new Set(['\r', '\n']);
const CTRL_C = '\u0003';
const CTRL_D = '\u0004';
const BACKSPACE = new Set(['\u007f', '\b']);

/**
 * The password of `pos staff add` and `pos staff set-password`, never from
 * argv (shell history, `ps`). In order: the first line of stdin with
 * --password-stdin; POS_STAFF_PASSWORD; a hidden prompt, asked twice, when
 * stdin is a TTY; else a usage error. The prompt goes to stderr and echoes
 * nothing, not even a mask.
 */
export async function staffPassword(how: {
  readonly command: string;
  readonly passwordStdin: boolean;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly stdin: PasswordInput;
  readonly prompt: (text: string) => void;
}): Promise<string> {
  if (how.passwordStdin) return nonEmpty(await firstLine(how.stdin), how.command);
  const fromEnv = how.env['POS_STAFF_PASSWORD'];
  if (fromEnv !== undefined && fromEnv !== '') return fromEnv;
  if (how.stdin.isTTY !== true || how.stdin.setRawMode === undefined) {
    throw new UsageError(`${how.command} needs a password: set POS_STAFF_PASSWORD, pass --password-stdin, or run it at a terminal to be asked`);
  }
  const first = nonEmpty(await hiddenLine(how.stdin, how.prompt, 'Password: '), how.command);
  const again = await hiddenLine(how.stdin, how.prompt, 'Password again: ');
  if (again !== first) throw new UsageError(`${how.command}: the passwords did not match; nothing was sent`);
  return first;
}

function nonEmpty(password: string, command: string): string {
  if (password === '') throw new UsageError(`${command} needs a password: it was empty`);
  return password;
}

async function firstLine(stdin: PasswordInput): Promise<string> {
  let text = '';
  for await (const chunk of stdin) {
    text += String(chunk);
    if (text.includes('\n')) break;
  }
  return text.split(/\r?\n/)[0] ?? '';
}

/**
 * One line typed in raw mode, so the terminal echoes nothing. Raw mode is
 * left on every path, Enter, Ctrl-C, Ctrl-D or a stream error; Ctrl-C arrives
 * as a character in raw mode, not a SIGINT, so it cancels here. Should the
 * process die mid-prompt, Node resets the terminal mode on exit.
 */
function hiddenLine(stdin: PasswordInput, prompt: (text: string) => void, question: string): Promise<string> {
  return new Promise((resolve, reject) => {
    /** What was typed, one code point each, so a backspace takes back the last one. */
    const typed: string[] = [];
    const finish = (end: () => void) => {
      stdin.removeListener('data', onData);
      stdin.removeListener('error', onError);
      stdin.setRawMode?.(false);
      stdin.pause();
      prompt('\n');
      end();
    };
    const onError = (error: Error) => {
      finish(() => {
        reject(error);
      });
    };
    const onData = (chunk: Buffer | string) => {
      for (const char of String(chunk)) {
        if (ENTER.has(char)) {
          finish(() => {
            resolve(typed.join(''));
          });
          return;
        }
        if (char === CTRL_C || (char === CTRL_D && typed.length === 0)) {
          finish(() => {
            reject(new UsageError('cancelled at the password prompt; nothing was sent'));
          });
          return;
        }
        if (BACKSPACE.has(char)) typed.pop();
        else if (char >= ' ') typed.push(char);
      }
    };
    // Raw mode before the prompt: a key typed the moment the prompt shows is not echoed.
    stdin.setRawMode?.(true);
    prompt(question);
    stdin.on('data', onData);
    stdin.on('error', onError);
    stdin.resume();
  });
}

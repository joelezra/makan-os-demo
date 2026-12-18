/** A value as GitHub's string functions read it: null is empty. */
const asText = (value: unknown): string => (typeof value === 'string' ? value : typeof value === 'number' || typeof value === 'boolean' ? String(value) : '');

/** A GitHub Actions expression (`${{ ... }}` or a bare `if:`) evaluated against `context`, for the workflow tests: literals, property paths, ==, !=, !, &&, ||, parentheses, fromJSON and startsWith (which, like GitHub's, ignores case). */
export function evaluate(source: string, context: Record<string, unknown>): unknown {
  const body = source.trim().replace(/^\$\{\{([\s\S]*)\}\}$/, '$1');
  const tokens = body.match(/'(?:[^']|'')*'|==|!=|&&|\|\||[!(),]|[\w.-]+/g) ?? [];
  let at = 0;
  const take = (expected?: string) => {
    const token = tokens[at++];
    if (token === undefined || (expected !== undefined && token !== expected)) throw new Error(`expected ${expected ?? "a token"} at ${String(at)} in ${body}`);
    return token;
  };
  const primary = (): unknown => {
    const token = take();
    if (token === '!') return !primary();
    if (token === '(') return [or(), take(')')][0];
    if (token.startsWith("'")) return token.slice(1, -1).replaceAll("''", "'");
    if (token === 'true' || token === 'false') return token === 'true';
    if (token === 'fromJSON') return [take('('), JSON.parse(String(or())) as unknown, take(')')][1];
    if (token === 'startsWith') {
      take('(');
      const text = asText(or());
      take(',');
      const start = asText(or());
      take(')');
      return text.toLowerCase().startsWith(start.toLowerCase());
    }
    return token.split('.').reduce<unknown>((value, key) => (value as Record<string, unknown> | undefined)?.[key], context) ?? null;
  };
  const comparison = (): unknown => {
    const left = primary();
    if (tokens[at] !== '==' && tokens[at] !== '!=') return left;
    const equal = take() === '==';
    return (left === primary()) === equal;
  };
  const and = (): unknown => {
    let value = comparison();
    while (tokens[at] === '&&') { take(); const right = comparison(); value = value ? right : value; }
    return value;
  };
  const or = (): unknown => {
    let value = and();
    while (tokens[at] === '||') { take(); const right = and(); value = value ? value : right; }
    return value;
  };
  const value = or();
  if (at !== tokens.length) throw new Error(`unparsed ${tokens.slice(at).join(' ')} in ${body}`);
  return value;
}

import { writeFileSync } from 'node:fs';
import { relative, sep } from 'node:path';
import { ESLint } from 'eslint';

/** What one ESLint run reports to the gate (lint.ts): per file it linted, its errors per rule, suppressed ones included; and the errors left after the suppressions, per rule (`''` a fatal error, which has no rule). */
export interface RunReport {
  readonly breaches: Readonly<Record<string, Readonly<Record<string, number>>>>;
  readonly left: Readonly<Record<string, Readonly<Record<string, number>>>>;
}

type Result = ESLint.LintResult;
type Message = Result['messages'][number];

/** Errors per rule, as ESLint's suppressions count them; with `fatal`, an error with no rule (a parse error) too, under `''`. */
function errorsByRule(messages: readonly Message[], fatal: boolean): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const message of messages) {
    const rule = message.ruleId ?? (fatal ? '' : null);
    if (message.severity === 2 && rule !== null) counts[rule] = (counts[rule] ?? 0) + 1;
  }
  return counts;
}

/**
 * The gate's ESLint formatter (`--format`): it writes the run's report to the
 * file MAKAN_LINT_REPORT names, counting a breach the suppressions file
 * suppressed as ESLint does (an error of a rule, `kind: 'file'`), then prints
 * ESLint's own stylish output.
 */
export default async function format(results: Result[], context: ESLint.ResultsMeta & { readonly cwd: string }): Promise<string> {
  const path = (result: Result) => relative(context.cwd, result.filePath).split(sep).join('/');
  const report: RunReport = {
    breaches: Object.fromEntries(
      results.map((result) => {
        const suppressed = result.suppressedMessages.filter((message) => message.suppressions.some((suppression) => suppression.kind === 'file'));
        return [path(result), errorsByRule([...result.messages, ...suppressed], false)];
      }),
    ),
    left: Object.fromEntries(results.map((result) => [path(result), errorsByRule(result.messages, true)])),
  };
  const target = process.env['MAKAN_LINT_REPORT'];
  if (target !== undefined && target !== '') writeFileSync(target, JSON.stringify(report));
  const stylish = await new ESLint({ cwd: context.cwd }).loadFormatter('stylish');
  return stylish.format(results, context);
}

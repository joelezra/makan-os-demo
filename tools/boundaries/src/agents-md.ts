import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { INLINE_RULES, rules, type RuleRow } from '../rules.ts';
import { REPO_ROOT } from './repo.ts';

export const AGENTS_MD = join(REPO_ROOT, 'AGENTS.md');
const BEGIN = '<!-- rules:begin (generated from tools/boundaries/rules.ts by `pnpm agents-md`) -->';
const END = '<!-- rules:end -->';

/**
 * AGENTS.md is loaded on every turn, so it carries the rows INLINE_RULES
 * names and one line pointing at the rest: a rule an agent only meets when a
 * tool goes red costs more in context here than it saves, and the tool names
 * it. The probe is that lookup, so no probe column.
 */
export function ruleTable(): string {
  const cell = (text: string) => text.replaceAll('|', '\\|');
  const rows = INLINE_RULES.map((id) => {
    const row: RuleRow | undefined = rules.find((candidate) => candidate.id === id);
    if (row === undefined) throw new Error(`INLINE_RULES names ${id}, which the table does not have`);
    return `| ${row.id} | ${cell(row.rule)} | ${[...new Set(row.checks.map((check) => check.enforcer))].join(', ')} |`;
  });
  const rest = rules.length - INLINE_RULES.length;
  return [
    BEGIN,
    '| Id | Rule | Enforcer |',
    '|---|---|---|',
    ...rows,
    '',
    `The other ${String(rest)} rules are in \`tools/boundaries/rules.ts\`, each with the engines that catch it and their probes: a red dependency-cruiser, ESLint or \`features check\` line leads with the rule's id, so look it up there.`,
    END,
  ].join('\n');
}

/** AGENTS.md with its rule table replaced by the current one. */
export function renderAgentsMd(current: string): string {
  const start = current.indexOf(BEGIN);
  const end = current.indexOf(END);
  if (start === -1 || end === -1) throw new Error(`AGENTS.md has no ${BEGIN} ... ${END} block`);
  return `${current.slice(0, start)}${ruleTable()}${current.slice(end + END.length)}`;
}

if (import.meta.main) writeFileSync(AGENTS_MD, renderAgentsMd(readFileSync(AGENTS_MD, 'utf8')));

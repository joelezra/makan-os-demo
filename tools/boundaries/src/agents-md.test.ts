import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { rules } from '../rules.ts';
import { AGENTS_MD, renderAgentsMd, ruleTable } from './agents-md.ts';

const inlineIds = (): string[] => [...ruleTable().matchAll(/^\| ([A-Z]\d\d) \|/gm)].map((match) => match[1] ?? '');

describe('AGENTS.md', () => {
  it('holds the current rule table (run `pnpm agents-md` after changing rules.ts)', () => {
    const current = readFileSync(AGENTS_MD, 'utf8');
    expect(current).toBe(renderAgentsMd(current));
  });

  it('carries 24 distinct rows, each a rule of rules.ts', () => {
    const ids = inlineIds();
    const known = new Set<string>(rules.map((row) => row.id));
    expect(ids).toHaveLength(24);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.filter((id) => !known.has(id))).toEqual([]);
  });

  it('points at tools/boundaries/rules.ts with the count of the rules it leaves out', () => {
    const shown = new Set(inlineIds());
    const left = new Set(rules.map((row) => row.id).filter((id) => !shown.has(id)));
    expect(ruleTable()).toContain(`The other ${String(left.size)} rules are in \`tools/boundaries/rules.ts\``);
  });
});

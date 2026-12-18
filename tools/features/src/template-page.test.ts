import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT } from './files.ts';
import { newFeature } from './new.ts';

const KIT_BANNED = new Set(['command', 'canIssue', 'canList']);
const REACT_BANNED = new Set(['useEffect', 'useLayoutEffect', 'useInsertionEffect']);
const TIMERS = new Set(['setTimeout', 'setInterval', 'requestAnimationFrame']);

function findings(file: string, text: string): string[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: string[] = [];
  const at = (node: ts.Node) => `${file}:${String(source.getLineAndCharacterOfPosition(node.getStart()).line + 1)}`;
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier) && node.importClause?.namedBindings !== undefined && ts.isNamedImports(node.importClause.namedBindings)) {
      const from = node.moduleSpecifier.text;
      for (const element of node.importClause.namedBindings.elements) {
        const name = (element.propertyName ?? element.name).text;
        if (from === '@makan/command-center/kit' && KIT_BANNED.has(name)) found.push(`E16 ${at(element)} the kit's ${name}`);
        if (from === 'react' && REACT_BANNED.has(name)) found.push(`E17 ${at(element)} React's ${name}`);
      }
    }
    if (ts.isPropertyAccessExpression(node) && REACT_BANNED.has(node.name.text)) found.push(`E17 ${at(node)} ${node.getText()}`);
    if (ts.isIdentifier(node) && TIMERS.has(node.text) && !ts.isPropertyAccessExpression(node.parent)) found.push(`E17 ${at(node)} ${node.text}`);
    if (ts.isPropertyAccessExpression(node) && TIMERS.has(node.name.text)) found.push(`E17 ${at(node)} ${node.getText()}`);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

describe('B10: the page `pnpm features new` copies', () => {
  it('the scan finds each E16 and E17 form it stands in for', () => {
    const page = [
      "import { useEffect, useLayoutEffect as early } from 'react';",
      "import { command, canIssue, canList as may } from '@makan/command-center/kit';",
      'React.useInsertionEffect(() => undefined);',
      'setTimeout(() => undefined, 1); window.setInterval(() => undefined, 1); requestAnimationFrame(() => undefined);',
    ].join('\n');
    expect(findings('probe.tsx', page)).toHaveLength(9);
  });

  it('copies a page with 0 E16 and E17 findings', () => {
    const root = mkdtempSync(join(tmpdir(), 'features-new-probe-'));
    try {
      cpSync(join(REPO_ROOT, 'features/_template'), join(root, 'features/_template'), { recursive: true });
      execFileSync('git', ['init', '-q'], { cwd: root });
      const pages = newFeature(root, 'probe').filter((file) => /^features\/probe\/ui\/.*\.tsx$/.test(file));
      expect(pages).toContain('features/probe/ui/tally.tsx');
      const all = pages.flatMap((page) => findings(page, readFileSync(join(root, page), 'utf8')));
      expect(all).toEqual([]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

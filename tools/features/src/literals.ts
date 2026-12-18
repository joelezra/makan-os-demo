import { ACTOR_KINDS, cliName, type Registry } from '@makan/contracts';
import ts from 'typescript';
import type { Finding } from './check.ts';

/**
 * F04, the copied-fact detector: a feature's names, as a string literal in
 * code outside its folder (tests included), are a fact copied out of it
 * (rate-limit.ts guarded '/api/g/:groupId/crm/start-sign-up', queries.ts
 * joined 'member', app.tsx matched /crm/members). The fix is always to
 * declare it in the manifest or the values entry and read it from there.
 *
 *   - the feature's name as a path segment of a literal: /(^|[^a-z0-9-])crm([^a-z0-9-]|$)/;
 *   - a command (or its CLI spelling), event, record, projection or process
 *     name as the whole literal.
 *
 * Module specifiers are not literals here (the import rules govern them),
 * nor are generated files (the generator is the feature's registration). An
 * actor kind is the kit's word, not a feature's fact, even where a feature
 * names a record the same (crm's `member`). A feature named after one
 * (`staff`) is found by its declared names and by its name as a
 * `/`-delimited path segment (`/api/g/:groupId/staff/...`), never by the bare
 * kind or a word in prose, which name the kind.
 */
export interface FeatureNames {
  readonly feature: string;
  readonly exact: ReadonlySet<string>;
}

const KIT_WORDS: ReadonlySet<string> = new Set(ACTOR_KINDS);

export function featureNames(registry: Registry): readonly FeatureNames[] {
  return registry.features.map((feature) => ({
    feature: feature.name,
    exact: new Set([
      ...Object.keys(feature.commands).flatMap((kind) => [kind, cliName(kind)]),
      ...Object.keys(feature.events),
      ...feature.records.map((record) => record.name),
      ...feature.projections.map((projection) => projection.name),
      ...feature.processes.map((process) => process.name),
    ].filter((name) => !KIT_WORDS.has(name))),
  }));
}

const isModuleSpecifier = (node: ts.Node): boolean => {
  const parent = node.parent;
  return (
    ts.isImportDeclaration(parent) ||
    ts.isExportDeclaration(parent) ||
    ts.isExternalModuleReference(parent) ||
    (ts.isLiteralTypeNode(parent) && ts.isImportTypeNode(parent.parent)) ||
    (ts.isCallExpression(parent) && (parent.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(parent.expression) && parent.expression.text === 'require')))
  );
};

/** Every string a file spells: literals, no-substitution templates, the text parts of templates and regular expressions, with their lines. */
function literalsOf(path: string, text: string): readonly { readonly value: string; readonly line: number }[] {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const found: { value: string; line: number }[] = [];
  const visit = (node: ts.Node) => {
    if ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isRegularExpressionLiteral(node)) && !isModuleSpecifier(node)) found.push({ value: node.text, line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1 });
    if (ts.isTemplateExpression(node)) {
      for (const part of [node.head, ...node.templateSpans.map((span) => span.literal)]) found.push({ value: part.text, line: source.getLineAndCharacterOfPosition(part.getStart()).line + 1 });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** A test or browser spec: most F04 findings (9 CI rounds in November 2026) were one spelling a real feature where any name would do. */
const TEST = /(^|\/)(tests|e2e)\/|\.(test|spec)\.[cm]?tsx?$/;
/** Made-up feature names a test can spell instead; any that becomes a real feature drops out. */
const MADE_UP = ['kds', 'till', 'bar', 'alpha', 'beta'];

export function literalRule(files: readonly { readonly path: string; readonly text: string }[], names: readonly FeatureNames[]): readonly Finding[] {
  const madeUp = MADE_UP.filter((name) => !names.some(({ feature }) => feature === name)).slice(0, 3).map((name) => `'${name}'`);
  return files.flatMap(({ path, text }) =>
    literalsOf(path, text).flatMap(({ value, line }) =>
      names.flatMap(({ feature, exact }): Finding[] => {
        if (path.startsWith(`features/${feature}/`)) return [];
        const name = feature.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        // A feature named after an actor kind: the bare kind and prose are the kit's word, a `/`-delimited segment (a route) is the feature's.
        const segment = KIT_WORDS.has(feature) ? value !== feature && new RegExp(`(^|/)${name}(/|$)`).test(value) : new RegExp(`(^|[^a-z0-9-])${name}([^a-z0-9-]|$)`).test(value);
        if (!segment && !exact.has(value)) return [];
        const what = value === feature ? 'is the feature name itself' : segment ? `has ${feature} as a path segment` : `is one of ${feature}'s declared names`;
        const fix = TEST.test(path)
          ? `in a test, spell a made-up name no feature has (${madeUp.join(', ')}), or read ${feature}'s from the registry`
          : `declare it in features/${feature} (the manifest: publicLimit, identity; the values entry: routes, settings) and read it from the registry or that entry`;
        return [{ rule: 'F04', file: path, line, message: `the literal '${value}' ${what}, outside features/${feature}`, fix }];
      }),
    ),
  );
}

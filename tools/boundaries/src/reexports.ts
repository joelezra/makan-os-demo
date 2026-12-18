import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';

/** Modules an exit may use but never pass on: R12 and R09 hold for their importers only. */
const PROTECTED = ['packages/contracts/src/reveal.ts', 'packages/cloud/src/store/identity-key.ts', 'packages/cloud/src/store/bearer-code-key.ts'];

export interface Cruised {
  readonly modules: readonly { readonly source: string; readonly dependencies: readonly { readonly module: string; readonly resolved: string; readonly dependencyTypes: readonly string[] }[] }[];
}

const exported = (node: ts.Node): boolean => ts.canHaveModifiers(node) && (ts.getModifiers(node) ?? []).some((m) => m.kind === ts.SyntaxKind.ExportKeyword);

/**
 * Every module that passes a protected module's binding on: `export ... from`,
 * `import { x }; export { x }`, `export const y = x` or `export default x`.
 * dependency-cruiser resolves the imports; the TypeScript parser reads the exports.
 */
export function reexports(root: string, cruised: Cruised): readonly { readonly file: string; readonly of: string }[] {
  const found: { file: string; of: string }[] = [];
  for (const module of cruised.modules) {
    for (const dependency of module.dependencies) {
      if (!PROTECTED.includes(dependency.resolved)) continue;
      if (dependency.dependencyTypes.includes('export')) {
        found.push({ file: module.source, of: dependency.resolved });
        continue;
      }
      const source = ts.createSourceFile(module.source, readFileSync(join(root, module.source), 'utf8'), ts.ScriptTarget.Latest, true);
      const locals = new Set<string>();
      for (const statement of source.statements) {
        if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier) || statement.moduleSpecifier.text !== dependency.module) continue;
        const clause = statement.importClause;
        if (clause?.name) locals.add(clause.name.text);
        const bindings = clause?.namedBindings;
        if (bindings && ts.isNamedImports(bindings)) for (const element of bindings.elements) locals.add(element.name.text);
        if (bindings && ts.isNamespaceImport(bindings)) locals.add(bindings.name.text);
      }
      const passes = source.statements.some(
        (statement) =>
          (ts.isExportDeclaration(statement) && statement.moduleSpecifier === undefined && statement.exportClause !== undefined && ts.isNamedExports(statement.exportClause) && statement.exportClause.elements.some((e) => locals.has((e.propertyName ?? e.name).text))) ||
          (ts.isVariableStatement(statement) && exported(statement) && statement.declarationList.declarations.some((d) => d.initializer !== undefined && ts.isIdentifier(d.initializer) && locals.has(d.initializer.text))) ||
          (ts.isExportAssignment(statement) && ts.isIdentifier(statement.expression) && locals.has(statement.expression.text)),
      );
      if (passes) found.push({ file: module.source, of: dependency.resolved });
    }
  }
  return found;
}

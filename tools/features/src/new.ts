import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { filesUnder } from './files.ts';
import { layout } from './layout.ts';

/**
 * `pnpm features new <name>`: copy features/_template to features/<name>,
 * the template's word renamed (`template` -> name, `Template` -> Name) in
 * every file and path, and a FEATURE.md to write. The template is compiled,
 * linted and tested like a feature, so the copy starts green; `features
 * gen` (run by main.ts after this) registers it with the shells.
 */
export function newFeature(root: string, name: string): readonly string[] {
  const features = layout.roots['features'];
  if (features?.template === undefined) throw new Error('layout.json names no feature template');
  if (!new RegExp(features.name).test(name) || name === features.template) throw new Error(`'${name}' is not a feature name (${features.name})`);
  const target = join(root, 'features', name);
  if (existsSync(target)) throw new Error(`features/${name} exists`);
  const pascal = name.replace(/(^|-)([a-z0-9])/g, (_match, _dash: string, next: string) => next.toUpperCase());
  const rename = (text: string) => text.replaceAll('Template', pascal).replaceAll('template', name);
  const from = `features/${features.template}/`;
  const created: string[] = [];
  for (const file of filesUnder(root).filter((path) => path.startsWith(from))) {
    const relative = file.slice(from.length);
    const to = `features/${name}/${rename(relative)}`;
    mkdirSync(dirname(join(root, to)), { recursive: true });
    if (relative === 'FEATURE.md') writeFileSync(join(root, to), `# ${name}\n\nWhat ${name} is for, who uses it, the words of its domain and the decisions behind it: the prose code cannot say. MAP.gen.md beside this file lists what the code declares.\n`);
    else if (/\.(ts|tsx|md|json)$/.test(relative)) writeFileSync(join(root, to), rename(readFileSync(join(root, file), 'utf8')));
    else copyFileSync(join(root, file), join(root, to));
    created.push(to);
  }
  return created;
}

/**
 * `pnpm features new-seam <name>`: copy seams/_template to seams/<name>, the
 * template's word renamed in every file and path (`'template'`, the seam's
 * name, -> its words, `card-reader` -> `'card reader'`; `TEMPLATE` ->
 * `CARD_READER`, `Template` -> `CardReader`, `template` -> `cardReader`), and
 * its device's native line added to seams/package.json `imports`. The
 * template is compiled, linted and tested like a seam, and `features gen`
 * (run by main.ts after this) composes it; the station's tests stay red
 * until a station kind (packages/station/src/kinds) or a station effect
 * names the seam, so a binding can pick it and F16 checks it.
 */
export function newSeam(root: string, name: string): readonly string[] {
  const seams = layout.roots['seams'];
  if (seams?.template === undefined) throw new Error('layout.json names no seam template');
  if (!new RegExp(seams.name).test(name) || name === seams.template) throw new Error(`'${name}' is not a seam name (${seams.name})`);
  const target = join(root, 'seams', name);
  if (existsSync(target)) throw new Error(`seams/${name} exists`);
  const words = name.split('-');
  const camel = words.map((word, i) => (i === 0 ? word : word.charAt(0).toUpperCase() + word.slice(1))).join('');
  const rename = (text: string) =>
    text
      .replaceAll(seams.template ?? '', name)
      .replaceAll("'template'", `'${words.join(' ')}'`)
      .replaceAll('TEMPLATE', words.join('_').toUpperCase())
      .replaceAll('Template', camel.charAt(0).toUpperCase() + camel.slice(1))
      .replaceAll('template', camel);
  const from = `seams/${seams.template}/`;
  const created: string[] = [];
  for (const file of filesUnder(root).filter((path) => path.startsWith(from))) {
    const to = `seams/${name}/${rename(file.slice(from.length))}`;
    mkdirSync(dirname(join(root, to)), { recursive: true });
    writeFileSync(join(root, to), rename(readFileSync(join(root, file), 'utf8')));
    created.push(to);
  }
  const manifest = join(root, 'seams/package.json');
  const own = `"#${seams.template}/native": `;
  const text = readFileSync(manifest, 'utf8');
  const line = text.split('\n').find((each) => each.trimStart().startsWith(own));
  if (line === undefined) throw new Error(`seams/package.json imports names no ${own.trim()}`);
  writeFileSync(manifest, text.replace(line, `${rename(line)}\n${line}`));
  return [...created, 'seams/package.json'];
}

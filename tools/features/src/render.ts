import type { FeatureMap, FieldDoc } from './model.ts';

/**
 * The domain half of MAP.gen.md, as aligned text (map.ts puts it in a code
 * block): sections in a fixed order, columns padded to the widest entry of
 * their section. Same map, same bytes.
 */
export function renderDomain(map: FeatureMap): string {
  const lines: string[] = [];
  const out = (line = '') => {
    lines.push(line.trimEnd());
  };
  const none = (items: readonly unknown[]) => (items.length === 0 ? '  (none)' : '');

  out(`commands (pos ${map.name} <name>)${none(map.commands)}`);
  const cliWidth = width(map.commands.map((c) => c.cli));
  const actorWidth = width(map.commands.map((c) => c.actorKinds.join(', ')));
  const indent = ' '.repeat(cliWidth + 4);
  for (const command of map.commands) {
    out(`  ${command.cli.padEnd(cliWidth)}  ${command.actorKinds.join(', ').padEnd(actorWidth)}  ${fields(command.fields)}`);
    out(`${indent}emits    ${list(command.emits)}`);
    out(`${indent}refuses  ${list(command.refuses)}`);
    out(`${indent}state    ${command.state}`);
  }
  out();

  out(`events${none(map.events)}`);
  const kindWidth = width(map.events.map((e) => e.kind));
  const traitWidth = width(map.events.map((e) => [e.scope, ...e.traits].join(', ')));
  for (const event of map.events) {
    out(`  ${event.kind.padEnd(kindWidth)}  v${String(event.version)}  ${[event.scope, ...event.traits].join(', ').padEnd(traitWidth)}  ${fields(event.payload)}`);
  }
  out();

  out(`records (personal, outside the log, identity indexed by HMAC key)${none(map.records)}`);
  const recordWidth = width(map.records.map((r) => r.name));
  const identityOf = (identity: readonly string[]) => `identity [${identity.join(', ')}]`;
  const identityWidth = width(map.records.map((r) => identityOf(r.identity)));
  const retentionWidth = width(map.records.map((r) => r.retention));
  for (const record of map.records) {
    out(`  ${record.name.padEnd(recordWidth)}  ${identityOf(record.identity).padEnd(identityWidth)}  ${record.retention.padEnd(retentionWidth)}  ${fields(record.fields)}`);
  }
  out();

  out(`projections (pos ${map.name} show <name>)${none(map.projections)}`);
  const projectionWidth = width(map.projections.map((p) => p.name));
  // A projection that lists its rows by descending key (UUIDv7: newest first) says so after its key.
  const keyOf = (p: (typeof map.projections)[number]) => `key ${p.key}${p.order === 'descending' ? ', descending' : ''}`;
  const keyWidth = width(map.projections.map(keyOf));
  for (const projection of map.projections) {
    out(`  ${projection.name.padEnd(projectionWidth)}  ${keyOf(projection).padEnd(keyWidth)}  <- ${projection.consumes.join(', ')}`);
    out(`  ${' '.repeat(projectionWidth)}  row ${fields(projection.row)}`);
  }
  out();

  out(`processes (pos ${map.name} drill <name> --scenario <s>)${none(map.processes)}`);
  for (const process of map.processes) {
    out(`  ${process.name}  on ${process.on.join(', ')} -> ${process.seam === null ? 'no seam' : `seam ${process.seam} [${process.scenarios.join(', ')}]`} -> ${process.issues.join(', ')}`);
    out(`  ${' '.repeat(process.name.length)}  ${process.intent}`);
  }
  out();

  out(`decider  ${map.decider.symbol}`);
  out(`  refusals  ${list(map.decider.refusals)}`);
  out();

  out(`consumes   ${list(map.consumes.map((c) => `${c.kind} (from ${c.from})`))}`);
  out(`consumers  ${list(map.consumers.map((c) => `${c.kind} (by ${c.by})`))}`);
  out(`importers  ${list(map.importers)}`);
  out();

  out(`symbols${none(map.symbols)}`);
  for (const symbol of map.symbols) out(`  ${symbol}`);
  out();

  while (lines.at(-1) === '') lines.pop();
  return `${lines.join('\n')}\n`;
}

function fields(docs: readonly FieldDoc[]): string {
  if (docs.length === 0) return '{}';
  return `{ ${docs.map((d) => `${d.name}${d.optional ? '?' : ''}: ${d.type}${d.personal ? ' [personal]' : ''}`).join(', ')} }`;
}

function list(items: readonly string[]): string {
  return items.length === 0 ? '(none)' : items.join(', ');
}

function width(items: readonly string[]): number {
  return Math.max(0, ...items.map((item) => item.length));
}

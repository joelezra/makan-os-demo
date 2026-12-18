import { randomBytes } from 'node:crypto';
import { parseArgs } from 'node:util';
import { GroupId, Instant, RecordId } from '@makan/contracts';
import { pgStore, pgliteSql, postgresSql } from '@makan/cloud';
import { registry } from '@makan/domain';
import { ChecksumMismatch, DEFAULT_RULE, listGroup, listMarkdown, removeGroup, type RemovalRule } from './removal.ts';

const USAGE = `pnpm remove-members list [--group <id>] [--member <id>]... | [--joined-before <instant>] [--source <tag>]...
pnpm remove-members remove --group <id> --checksum <sha256 from list> [the same rule flags as list]

On DATABASE_URL, else the PGlite directory PGLITE_DIR. list reads every group with events (or one) and
prints the members to remove as Markdown; remove deletes them from one group, only when its plan has
the checksum list printed. --member picks those members and nothing else; without it, the default is
joined before ${String(DEFAULT_RULE.joinedBefore)}, or source ${DEFAULT_RULE.sources.join(', ')}.`;

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { group: { type: 'string' }, checksum: { type: 'string' }, 'joined-before': { type: 'string' }, source: { type: 'string', multiple: true }, member: { type: 'string', multiple: true }, help: { type: 'boolean' } },
});
const mode = positionals[0];
if (values.help === true || (mode !== 'list' && mode !== 'remove')) {
  process.stdout.write(`${USAGE}\n`);
  process.exit(values.help === true ? 0 : 2);
}
const named = (values.member ?? []).map((id) => RecordId.parse(id));
const rule: RemovalRule =
  named.length > 0
    ? { joinedBefore: values['joined-before'] === undefined ? null : Instant.parse(values['joined-before']), sources: values.source ?? [], memberIds: named }
    : { joinedBefore: values['joined-before'] === undefined ? DEFAULT_RULE.joinedBefore : Instant.parse(values['joined-before']), sources: values.source ?? DEFAULT_RULE.sources, memberIds: [] };
const databaseUrl = process.env['DATABASE_URL'];
const dataDir = process.env['PGLITE_DIR'];
if (databaseUrl === undefined && dataDir === undefined) {
  process.stderr.write('set DATABASE_URL or PGLITE_DIR\n');
  process.exit(2);
}
const sql = databaseUrl !== undefined ? postgresSql(databaseUrl) : await pgliteSql(dataDir);
// The removal computes no identity key (it reads records by id and deletes them by id), so no secret is needed.
const store = pgStore(sql, { clock: () => Instant.parse(new Date().toISOString()), identityKeySecret: randomBytes(32), registry });
try {
  if (mode === 'list') {
    const groups = values.group === undefined ? await store.groupsWithEvents() : [GroupId.parse(values.group)];
    const lists = [];
    for (const groupId of groups) lists.push(await listGroup(store, groupId, rule));
    process.stdout.write(listMarkdown(lists, rule));
  } else {
    if (values.group === undefined || values.checksum === undefined) throw new Error('remove needs --group and --checksum');
    const plan = await removeGroup(store, GroupId.parse(values.group), rule, values.checksum);
    process.stdout.write(plan.eventIds.length === 0 && plan.ids.length === 0 ? `nothing to remove in group ${values.group}\n` : `removed ${String(plan.members.length)} members and ${String(plan.eventIds.length)} events from group ${values.group}; projections rebuilt\n`);
  }
} catch (error) {
  if (!(error instanceof ChecksumMismatch)) throw error;
  process.stderr.write(`refused, nothing removed: ${error.message}\n`);
  process.exitCode = 1;
} finally {
  await sql.end();
}

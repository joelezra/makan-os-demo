import { Body, Fact, Stack, Title, useCopy, useRows } from '@makan/station/kit';
import { GROUP_ROW, type RowOf } from '@makan/contracts';
import { tally } from '../domain/index.ts';
import { copy } from './copy.ts';

/** The tally a station shows: the group's row, or 0 before anything was added; undefined while the rows are read. */
export function shownTotal(rows: ReadonlyMap<string, RowOf<typeof tally>> | undefined): number | undefined {
  return rows === undefined ? undefined : (rows.get(GROUP_ROW)?.total ?? 0);
}

/** screens.tally: the `template-tally` projection, read on the station from its own event store. */
export function Tally() {
  const say = useCopy(copy);
  const total = shownTotal(useRows(tally));
  return (
    <Stack>
      <Title>{say('title')}</Title>
      {total === undefined ? <Body tone="muted">{say('loading')}</Body> : <Fact label={say('total')} value={String(total)} />}
    </Stack>
  );
}

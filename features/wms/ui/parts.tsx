import { useState } from 'react';
import { Button, DetailSection, Notice, Row, Text, TextField, type Problem } from '@makan/command-center/kit';
import { SOURCE_SYSTEMS, foldKey } from '../domain/values.ts';
import { LONGEST, type Issued } from './stock.ts';
import { t, type SourceSystem } from './strings.ts';

/** A one-way action at the foot of a sheet (take off the list, stop using): its button, then once more to be sure, with the answer's words if it fails. */
export function EndAction({ title, lead, start, confirm, busyLabel, run, onDone }: { readonly title?: string; readonly lead: string; readonly start: string; readonly confirm: string; readonly busyLabel: string; readonly run: () => Promise<Issued>; readonly onDone: () => void }) {
  const [state, setState] = useState<'idle' | 'confirm' | 'busy'>('idle');
  const [failure, setFailure] = useState<string>();
  const end = async () => {
    setState('busy');
    setFailure(undefined);
    const issued = await run();
    if (issued.kind === 'done') {
      onDone();
      return;
    }
    setState('confirm');
    setFailure(issued.words);
  };
  return (
    <DetailSection title={title ?? start}>
      <Text tone="muted" pretty>
        {lead}
      </Text>
      {failure !== undefined && <Notice tone="error">{failure}</Notice>}
      {state === 'idle' ? (
        <Row>
          <Button
            type="button"
            variant="danger"
            onClick={() => {
              setState('confirm');
            }}
          >
            {start}
          </Button>
        </Row>
      ) : (
        <Row>
          <Button type="button" variant="danger" busy={state === 'busy'} busyLabel={busyLabel} onClick={() => void end()}>
            {confirm}
          </Button>
          <Button
            type="button"
            variant="secondary"
            disabled={state === 'busy'}
            onClick={() => {
              setState('idle');
              setFailure(undefined);
            }}
          >
            {t.common.cancel}
          </Button>
        </Row>
      )}
    </DetailSection>
  );
}


/** A refusal's field among the codes in other systems: `source id taken` names its system (decision D-041). */
export const sourceSystemOf = (issued: Issued): SourceSystem | undefined =>
  issued.kind === 'refused' && issued.refusal === 'source id taken' ? SOURCE_SYSTEMS.find((system) => system === issued.detail['sourceId.system']) : undefined;

/**
 * `source id taken` in words naming the one on the page's list that holds
 * the code, matched as the decider matches it (foldKey); the answer's own
 * words when the list the page holds does not show it.
 */
export function sourceIdTakenWords(issued: Issued, system: SourceSystem, listed: readonly { readonly name: string; readonly sourceIds: Readonly<Partial<Record<SourceSystem, string>>> }[]): string {
  if (issued.kind !== 'refused') return issued.kind === 'failed' ? issued.words : '';
  const id = String(issued.detail['sourceId.id'] ?? '');
  const holder = listed.find((one) => {
    const held = one.sourceIds[system];
    return held !== undefined && foldKey(held) === foldKey(id);
  });
  return holder === undefined ? issued.words : t.common.sourceIdHeldBy(holder.name, id, system);
}

/** A code box for each other system an item or supplier has a code in, each optional; the one a refusal names shows it. */
export function SourceIdFields({ fields, typed, problems, onChange }: { readonly fields: Readonly<Record<SourceSystem, { readonly label: string; readonly hint: string }>>; readonly typed: Readonly<Record<SourceSystem, string>>; readonly problems: Readonly<Partial<Record<SourceSystem, Problem>>>; readonly onChange: (typed: Record<SourceSystem, string>) => void }) {
  return (
    <>
      {SOURCE_SYSTEMS.map((system) => (
        <TextField
          key={system}
          label={fields[system].label}
          optionalLabel={t.common.optional}
          hint={fields[system].hint}
          width="short"
          autoComplete="off"
          value={typed[system]}
          maxLength={LONGEST.sourceId}
          error={problems[system]}
          onChange={(event) => {
            onChange({ ...typed, [system]: event.target.value });
          }}
        />
      ))}
    </>
  );
}

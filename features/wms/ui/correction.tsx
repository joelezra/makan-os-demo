import { useMemo, useState } from 'react';
import { Button, Form, Loading, Notice, Section, Text, TextAreaField, TextField, fieldProblem, rowsOf, type MarketFormat, type Problem } from '@makan/command-center/kit';
import { MOST_CORRECTION_REASON_CHARS } from '../domain/values.ts';
import { issue, useLoaded, wms } from './stock.ts';
import { t } from './strings.ts';

interface LineNow {
  readonly lineNumber: number;
  readonly name: string;
  readonly baseUnit: 'gram' | 'millilitre' | 'piece';
  readonly baseUnits: number;
  readonly costSen: number;
}

interface Typed {
  readonly units: string;
  readonly cost: string;
}

type Field = 'reason' | 'lines';

const isWholeOrZero = (typed: string) => /^\d+$/.test(typed.trim());

function CorrectionForm({ groupId, movementId, lines, costs, format, onSaved }: { readonly groupId: string; readonly movementId: string; readonly lines: readonly LineNow[]; readonly costs: boolean; readonly format: MarketFormat; readonly onSaved: (text: string) => void }) {
  const words = t.correct;
  const [reason, setReason] = useState('');
  const [typed, setTyped] = useState<readonly Typed[]>(lines.map((line) => ({ units: String(line.baseUnits), cost: '' })));
  const [problems, setProblems] = useState<Partial<Record<Field, Problem>>>({});
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();

  const costOf = (cost: string): number | null | 'bad' => {
    if (cost.trim() === '') return null;
    if (/^0+(\.0+)?$/.test(cost.trim())) return 0;
    return format.parseMoney(cost) ?? 'bad';
  };

  const save = async () => {
    const found: Partial<Record<Field, Problem>> = {};
    if (reason.trim() === '') found.reason = fieldProblem(words.problems.reason);
    const given = lines.map((line, at) => ({ line, units: typed[at]?.units ?? '', cost: costOf(typed[at]?.cost ?? '') }));
    if (given.some((each) => !isWholeOrZero(each.units) || each.cost === 'bad')) found.lines = fieldProblem(words.problems.lines);
    const changed = given.flatMap((each) => {
      if (each.cost === 'bad') return [];
      const baseUnits = Number(each.units);
      return baseUnits === each.line.baseUnits && (each.cost === null || each.cost === each.line.costSen) ? [] : [{ lineNumber: each.line.lineNumber, baseUnits, costSen: each.cost }];
    });
    if (found.lines === undefined && changed.length === 0) found.lines = fieldProblem(words.problems.nothing);
    setProblems(found);
    if (Object.keys(found).length > 0) return;
    setBusy(true);
    setFailure(undefined);
    const issued = await issue(groupId, 'correct-stock-movement', { movementId, reason: reason.trim(), lines: changed });
    setBusy(false);
    if (issued.kind === 'done') {
      onSaved(words.saved);
      return;
    }
    setFailure(issued.words);
  };

  return (
    <Form label={words.title} onSubmit={() => void save()} submit={words.submit} busy={busy} busyLabel={t.common.saving} failure={failure}>
      <Text tone="muted" pretty>
        {costs ? words.leadStockIn : words.leadWaste}
      </Text>
      {lines.map((line, at) => (
        <Section key={line.lineNumber} look="inset" title={words.lineTitle(line.lineNumber, line.name)}>
          <Text tone="muted">{words.now(t.common.amount(format.count(line.baseUnits), line.baseUnit, line.baseUnits === 1), format.balance(line.costSen))}</Text>
          <TextField
            label={words.quantity(t.common.units[line.baseUnit].toLowerCase())}
            inputMode="numeric"
            width="short"
            autoComplete="off"
            value={typed[at]?.units ?? ''}
            error={at === 0 ? problems.lines : undefined}
            onChange={(event) => {
              setTyped(typed.map((each, index) => (index === at ? { ...each, units: event.target.value } : each)));
            }}
          />
          {costs && (
            <TextField
              label={words.cost}
              optionalLabel={t.common.optional}
              hint={words.costHint}
              inputMode="decimal"
              width="short"
              autoComplete="off"
              value={typed[at]?.cost ?? ''}
              onChange={(event) => {
                setTyped(typed.map((each, index) => (index === at ? { ...each, cost: event.target.value } : each)));
              }}
            />
          )}
        </Section>
      ))}
      <TextAreaField
        label={words.reason}
        hint={words.reasonHint}
        maxLength={MOST_CORRECTION_REASON_CHARS}
        value={reason}
        error={problems.reason}
        onChange={(event) => {
          setReason(event.target.value);
        }}
      />
    </Form>
  );
}

/**
 * The correction of one movement, its lines as they now stand after any
 * correction read when it opens (stock-movement-figures), so a second
 * correction starts from the first.
 */
export function CorrectMovement({ groupId, movementId, names, format, onSaved }: { readonly groupId: string; readonly movementId: string; readonly names: (stockItemId: string) => string; readonly format: MarketFormat; readonly onSaved: (text: string) => void }) {
  const read = useMemo(
    () => async (group: string) => {
      const [row] = rowsOf(await wms.show(group, 'stock-movement-figures', { movementId, limit: 1 }));
      if (row === undefined) throw new Error(`wms: no figures for movement ${movementId}`);
      return row;
    },
    [movementId],
  );
  const { loaded, failure, reload } = useLoaded(groupId, read);
  if (loaded === undefined) return <Loading label={t.common.loading} />;
  if (loaded === null)
    return (
      <Notice
        tone="error"
        action={
          <Button variant="secondary" onClick={() => void reload()}>
            {t.common.retry}
          </Button>
        }
      >
        {failure ?? t.common.loadFailed}
      </Notice>
    );
  const lines: readonly LineNow[] = loaded.lines.map((line) => ({ lineNumber: line.lineNumber, name: names(line.stockItemId), baseUnit: line.baseUnit, baseUnits: line.now.baseUnits, costSen: line.now.costSen }));
  return (
    <>
      {loaded.correctedBy.length > 0 && <Text tone="muted">{t.correct.corrected(loaded.correctedBy.length)}</Text>}
      <CorrectionForm groupId={groupId} movementId={movementId} lines={lines} costs={loaded.kind !== 'waste'} format={format} onSaved={onSaved} />
    </>
  );
}

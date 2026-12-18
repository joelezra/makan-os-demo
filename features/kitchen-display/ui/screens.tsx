import { useCallback, useEffect, useState } from 'react';
import { Chip, Form, Loading, Notice, Section, SelectField, fieldProblem, type PageProps } from '@makan/command-center/kit';
import type { StationRow } from '../../organisation/domain/index.ts';
import type { routes } from '../domain/values.ts';
import { kitchenOf, type Department } from './departments.tsx';
import { KitchenPage, issue, rows, type At } from './kitchen.tsx';
import { t } from './strings.ts';

/** What a kitchen screen boots into, as `set kds view` takes it; a `kds-views` row's view is one. */
export type View = { readonly show: 'whole order' } | { readonly show: 'department'; readonly department: string };


/** The picker's value of a screen no manager has given a view yet: shown as "Not set", never saved. */
const UNSET = 'unset';

/** A view as the picker's value: '' for the whole order, else the department's key; UNSET with no view yet. */
const pickedOf = (view: View | undefined): string => (view === undefined ? UNSET : view.show === 'whole order' ? '' : view.department);
const viewOf = (picked: string): View => (picked === '' ? { show: 'whole order' } : { show: 'department', department: picked });

/** `/kitchen/screens` (routes.screens): each kitchen screen of the outlet with the view it boots into, set with `set kds view`. */
export default function ScreensPage({ groupId }: PageProps<typeof routes.screens>) {
  return (
    <KitchenPage groupId={groupId} here="screens" configures title={t.screens.title} lead={t.screens.lead}>
      {(at) => <Screens at={at} />}
    </KitchenPage>
  );
}

function Screens({ at }: { readonly at: At }) {
  const [data, setData] = useState<{ readonly departments: readonly Department[]; readonly views: ReadonlyMap<string, View> } | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    Promise.all([kitchenOf(at), rows(at.groupId, 'kds-views')]).then(
      ([kitchen, views]) => {
        setData({ departments: kitchen.departments, views: new Map(views.filter((row) => row.outletId === at.outlet.outletId).map((row) => [row.stationId, row.view])) });
      },
      () => {
        setFailed(true);
      },
    );
  }, [at]);

  useEffect(load, [load]);

  if (failed) return <Notice tone="error">{t.common.loadFailed}</Notice>;
  if (data === null) return <Loading label={t.common.loading} />;
  if (at.screens.length === 0) return <Notice tone="info">{t.screens.empty}</Notice>;

  return (
    <>
      {at.screens.map((screen) => (
        <ScreenView key={screen.stationId} at={at} screen={screen} departments={data.departments} view={data.views.get(screen.stationId)} onSaved={load} />
      ))}
    </>
  );
}

/** One kitchen screen's view; `view` undefined when no manager has set one (the screen shows the whole order until then). */
function ScreenView({ at, screen, departments, view, onSaved }: { readonly at: At; readonly screen: StationRow; readonly departments: readonly Department[]; readonly view: View | undefined; readonly onSaved: () => void }) {
  const [picked, setPicked] = useState(pickedOf(view));
  const [state, setState] = useState<{ readonly kind: 'idle' | 'busy' | 'saved' | 'unpicked' } | { readonly kind: 'failed'; readonly words: string }>({ kind: 'idle' });

  const save = async () => {
    if (picked === UNSET) {
      setState({ kind: 'unpicked' });
      return;
    }
    setState({ kind: 'busy' });
    const issued = await issue(at.groupId, 'set-kds-view', { outletId: at.outlet.outletId, stationId: screen.stationId, view: viewOf(picked) });
    if (issued.kind === 'done') {
      setState({ kind: 'saved' });
      onSaved();
    } else setState({ kind: 'failed', words: issued.words });
  };

  return (
    <Section title={screen.name} aside={view?.show === 'whole order' ? <Chip tone="brand">{t.screens.pass}</Chip> : undefined}>
      <Form label={t.screens.saveFor(screen.name)} onSubmit={() => void save()} submit={t.common.save} submitVariant="secondary" busy={state.kind === 'busy'} busyLabel={t.common.saving} failure={state.kind === 'failed' ? state.words : undefined} also={state.kind === 'saved' ? <Chip tone="ok">{t.screens.saved}</Chip> : null}>
        <SelectField
          width="choice"
          label={t.screens.shows}
          hint={picked === UNSET ? t.screens.unsetHint : undefined}
          error={state.kind === 'unpicked' ? fieldProblem(t.screens.pick) : undefined}
          value={picked}
          onChange={(event) => {
            setPicked(event.target.value);
            setState({ kind: 'idle' });
          }}
        >
          {picked === UNSET && (
            <option value={UNSET} disabled>
              {t.screens.unset}
            </option>
          )}
          <option value="">{t.screens.wholeOrder}</option>
          {departments.map((department) => (
            <option key={department.department} value={department.department}>
              {t.screens.department(department.name)}
            </option>
          ))}
        </SelectField>
      </Form>
    </Section>
  );
}

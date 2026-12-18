import { SelectField } from '@makan/command-center/kit';
import { office } from './office.strings.ts';

/** The outlet a managers' roster page shows, as a choice when the manager holds more than one. */
export function OutletPick({ outlets, outletId, onPick }: { readonly outlets: readonly { readonly outletId: string; readonly name: string }[]; readonly outletId: string; readonly onPick: (outletId: string) => void }) {
  if (outlets.length < 2) return null;
  return (
    <SelectField
      label={office.common.outlet}
      value={outletId}
      onChange={(event) => {
        onPick(event.target.value);
      }}
    >
      {outlets.map((outlet) => (
        <option key={outlet.outletId} value={outlet.outletId}>
          {outlet.name}
        </option>
      ))}
    </SelectField>
  );
}

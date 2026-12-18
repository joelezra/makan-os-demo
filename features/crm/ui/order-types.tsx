import { Checkbox, FieldGroup, type Problem } from '@makan/command-center/kit';
import type { OrderType } from '../domain/index.ts';
import { ORDER_TYPES } from '../domain/values.ts';
import { t } from './strings.ts';

/**
 * The orders an offer's vouchers work on, on the forms that publish an offer:
 * a tick for dine in and one for takeaway, as on the cash voucher run form.
 * A new offer starts with none ticked, so the manager says which, and an
 * offer names at least one (`publish offer` turns away none).
 */
export function OrderTypesField({ ticked, onTicked, error }: { readonly ticked: readonly OrderType[]; readonly onTicked: (types: readonly OrderType[]) => void; readonly error: Problem | undefined }) {
  return (
    <FieldGroup legend={t.eventQr.orderTypes} hint={t.eventQr.orderTypesHint} error={error}>
      {() =>
        ORDER_TYPES.map((type) => (
          <Checkbox
            key={type}
            label={t.printRuns.cash.orderType[type]}
            checked={ticked.includes(type)}
            onChange={(event) => {
              onTicked(ORDER_TYPES.filter((other) => (other === type ? event.target.checked : ticked.includes(other))));
            }}
          />
        ))
      }
    </FieldGroup>
  );
}

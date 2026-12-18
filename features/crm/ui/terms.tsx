import { useState } from 'react';
import { Form, LinesField, Notice, SelectField, Text, command, newCommandId, toSignIn } from '@makan/command-center/kit';
import { DEFAULT_CRM_SETTINGS, VOUCHER_TERMS, defaultTermsOf } from '../domain/values.ts';
import { t } from './strings.ts';
import { crm } from './reads.ts';

/**
 * A voucher's own terms and conditions, and the default terms a new one
 * starts with. Each voucher carries its own lines (`publish offer` with
 * `terms.conditions`); the defaults (crm settings, `set voucher conditions`)
 * only pre-fill the forms that make one, and never touch a voucher made.
 */

/** A brand of the group, as the organisation's `brands` lists it. */
export interface Brand {
  readonly brandId: string;
  readonly name: string;
}

/** The default terms as crm settings hold them: the group's, and each brand's own. */
export interface Defaults {
  readonly voucherConditions: readonly string[];
  readonly brandConditions: readonly { readonly brandId: string; readonly conditions: readonly string[] }[];
}

/** The default terms in force, or undefined when they could not be read: a form then leaves its untouched lines to the decider's defaults. */
export async function loadDefaults(groupId: string): Promise<Defaults | undefined> {
  try {
    const outcome = await crm.show(groupId, 'crm-settings', {});
    if (outcome.outcome !== 'rows') return undefined;
    const settings = outcome.rows[0]?.settings;
    return { voucherConditions: settings?.voucherConditions ?? DEFAULT_CRM_SETTINGS.voucherConditions, brandConditions: settings?.brandConditions ?? DEFAULT_CRM_SETTINGS.brandConditions };
  } catch {
    return undefined;
  }
}

/** The lines as `publish offer` takes them: trimmed, blanks dropped. */
export const linesOf = (lines: readonly string[]): string[] => lines.map((line) => line.trim()).filter((line) => line !== '');

/**
 * The lines a voucher form shows: the ones staff typed (`own`), else the
 * defaults for its brands. `publish` is what `publish offer` carries: the
 * lines as shown, blanks dropped, or nothing while untouched and the
 * defaults unread, so the decider gives the defaults in force.
 */
export function voucherTerms(own: readonly string[] | null, defaults: Defaults | undefined, brandIds: readonly string[]): { readonly shown: readonly string[]; readonly publish: { readonly conditions?: string[] } } {
  const shown = own ?? (defaults === undefined ? [] : defaultTermsOf(defaults, brandIds));
  return { shown, publish: own === null && defaults === undefined ? {} : { conditions: linesOf(shown) } };
}

const words = { line: t.terms.line, remove: t.terms.remove, add: t.terms.add };

/** One voucher's terms and conditions, a line each. */
export function TermsField({ lines, onLines, hint }: { readonly lines: readonly string[]; readonly onLines: (lines: readonly string[]) => void; readonly hint: string }) {
  return <LinesField legend={t.terms.legend} hint={hint} lines={lines} onLines={onLines} max={VOUCHER_TERMS.lines} maxLength={VOUCHER_TERMS.length} words={words} />;
}

/**
 * The default terms a new voucher starts with: a brand's own for a voucher
 * of that brand (`brandConditions`), else the group's (`voucherConditions`).
 * '' is the group's in `drafts`. Saving changes no voucher already made.
 */
export function DefaultTermsForm({ groupId, brands, defaults, onSaved }: { readonly groupId: string; readonly brands: readonly Brand[]; readonly defaults: Defaults | undefined; readonly onSaved: (next: Defaults) => void }) {
  const [drafts, setDrafts] = useState<Readonly<Record<string, readonly string[]>>>(() => Object.fromEntries([['', defaults?.voucherConditions ?? []], ...(defaults?.brandConditions ?? []).map((brand) => [brand.brandId, brand.conditions] as const)]));
  const [scope, setScope] = useState('');
  const [state, setState] = useState<'idle' | 'busy' | 'saved' | 'failed'>('idle');

  if (defaults === undefined) return <Notice tone="error">{t.defaultTerms.loadFailed}</Notice>;

  const save = async () => {
    const all = ['', ...brands.map((brand) => brand.brandId)].map((at) => linesOf(drafts[at] ?? []));
    const next = { voucherConditions: all[0] ?? [], brandConditions: brands.flatMap((brand, at) => ((all[at + 1] ?? []).length > 0 ? [{ brandId: brand.brandId, conditions: all[at + 1] ?? [] }] : [])) };
    setState('busy');
    try {
      const outcome = await command(groupId, 'crm', 'set-voucher-conditions', next, newCommandId());
      if (outcome.outcome === 'unauthenticated' || outcome.outcome === 'not allowed') {
        toSignIn();
        return;
      }
      setState(outcome.outcome === 'accepted' ? 'saved' : 'failed');
      if (outcome.outcome === 'accepted') onSaved(next);
    } catch {
      setState('failed');
    }
  };

  return (
    <Form label={t.defaultTerms.title} onSubmit={() => void save()} submit={t.defaultTerms.save} busy={state === 'busy'} busyLabel={t.defaultTerms.saving} failure={state === 'failed' ? t.defaultTerms.failed : undefined}>
      <Text tone="muted">{brands.length > 0 ? t.defaultTerms.leadBrands : t.defaultTerms.lead}</Text>
      {brands.length > 0 && (
        <SelectField
          label={t.defaultTerms.scope}
          value={scope}
          onChange={(event) => {
            setScope(event.target.value);
          }}
        >
          <option value="">{t.defaultTerms.everyBrand}</option>
          {brands.map((brand) => (
            <option key={brand.brandId} value={brand.brandId}>
              {brand.name}
            </option>
          ))}
        </SelectField>
      )}
      <LinesField
        legend={t.defaultTerms.label}
        lines={drafts[scope] ?? []}
        onLines={(lines) => {
          setDrafts({ ...drafts, [scope]: lines });
          setState('idle');
        }}
        max={VOUCHER_TERMS.lines}
        maxLength={VOUCHER_TERMS.length}
        words={words}
      />
      {state === 'saved' && <Notice tone="info">{t.defaultTerms.saved}</Notice>}
    </Form>
  );
}

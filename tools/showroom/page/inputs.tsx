import { Checkbox, SelectField, TextField } from '@makan/command-center/kit';
import type { Input } from '../src/contract.ts';

type Leaf = string | number | boolean;

export type Values = Readonly<Record<string, unknown>>;

function at(value: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((into, key) => (typeof into === 'object' && into !== null ? (into as Record<string, unknown>)[key] : undefined), value);
}

function withLeaf(value: unknown, path: readonly string[], leaf: Leaf): unknown {
  const [key, ...rest] = path;
  if (key === undefined) return leaf;
  if (Array.isArray(value)) return (value as readonly unknown[]).map((item, i) => (String(i) === key ? withLeaf(item, rest, leaf) : item));
  const object = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
  return { ...object, [key]: withLeaf(object[key], rest, leaf) };
}

export const initialValues = (inputs: readonly Input[]): Values => Object.fromEntries(inputs.map((input) => [input.file, input.value]));

export const changedCount = (inputs: readonly Input[], values: Values) => inputs.flatMap((input) => input.fields.filter((field) => at(values[input.file], field.path) !== at(input.value, field.path))).length;

export function Settings({ inputs, values, onChange, disabled }: { readonly inputs: readonly Input[]; readonly values: Values; readonly onChange: (values: Values) => void; readonly disabled: boolean }) {
  return (
    <div className="showroom-settings">
      {inputs
        .filter((input) => input.fields.length > 0)
        .map((input) => (
          <fieldset key={input.file} className="showroom-setting-group" disabled={disabled}>
            <legend className="showroom-label">{input.title}</legend>
            {input.fields.map((field) => {
              const original = at(input.value, field.path);
              const current = at(values[input.file], field.path);
              const set = (leaf: Leaf) => {
                onChange({ ...values, [input.file]: withLeaf(values[input.file], field.path.split('.'), leaf) });
              };
              const className = current === original ? 'showroom-setting' : 'showroom-setting is-changed';
              if (field.choices !== undefined) {
                const choices = field.choices;
                return (
                  <div key={field.path} className={className}>
                    <SelectField
                      label={field.label}
                      value={String(current)}
                      onChange={(event) => {
                        set(choices.find((choice) => String(choice.value) === event.target.value)?.value ?? event.target.value);
                      }}
                    >
                      {choices.map((choice) => (
                        <option key={String(choice.value)} value={String(choice.value)}>
                          {choice.label}
                        </option>
                      ))}
                    </SelectField>
                  </div>
                );
              }
              if (typeof original === 'boolean')
                return (
                  <div key={field.path} className={`${className} showroom-setting-check`}>
                    <Checkbox
                      label={field.label}
                      checked={current === true}
                      onChange={(event) => {
                        set(event.target.checked);
                      }}
                    />
                  </div>
                );
              return (
                <div key={field.path} className={className}>
                  <TextField
                    label={field.label}
                    type={typeof original === 'number' ? 'number' : 'text'}
                    inputMode={typeof original === 'number' ? 'numeric' : undefined}
                    value={typeof current === 'string' || typeof current === 'number' ? String(current) : ''}
                    onChange={(event) => {
                      set(typeof original === 'number' ? Number(event.target.value) : event.target.value);
                    }}
                  />
                </div>
              );
            })}
          </fieldset>
        ))}
    </div>
  );
}

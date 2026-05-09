import type { EnumSchema } from "@fnayr/ecs";
import { isMixedValue, type MixedValue } from "./mixedValue";

type Props = {
  value: string | MixedValue;
  schema: EnumSchema;
  onChange: (value: string) => void;
};

export function EnumField({ value, schema, onChange }: Props) {
  const isMixed = isMixedValue(value);
  return (
    <select
      value={isMixed ? "" : value}
      onChange={(e) => onChange(e.target.value)}
      className="bg-input border border-subtle rounded px-1.5 py-1 w-full text-primary outline-none focus:border-focus hover:border-border cursor-pointer text-body"
    >
      {isMixed && (
        <option value="" disabled>
          mixed
        </option>
      )}
      {schema.values.map((v) => (
        <option key={v} value={v}>
          {v}
        </option>
      ))}
    </select>
  );
}

import { isMixedValue, type MixedValue } from "./mixedValue";

type Props = {
  value: string | MixedValue;
  onChange: (value: string) => void;
};

export function StringField({ value, onChange }: Props) {
  const isMixed = isMixedValue(value);
  return (
    <input
      type="text"
      value={isMixed ? "" : value}
      placeholder={isMixed ? "mixed" : undefined}
      onChange={(e) => onChange(e.target.value)}
      className="bg-input border border-subtle rounded px-1.5 py-1 w-full text-primary outline-none focus:border-focus hover:border-border text-body"
    />
  );
}

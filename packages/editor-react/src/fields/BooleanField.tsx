import { useEffect, useRef } from "react";
import { isMixedValue, type MixedValue } from "./mixedValue";

type Props = {
  value: boolean | MixedValue;
  onChange: (value: boolean) => void;
};

export function BooleanField({ value, onChange }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const isMixed = isMixedValue(value);

  useEffect(() => {
    if (inputRef.current) {
      inputRef.current.indeterminate = isMixed;
    }
  }, [isMixed]);

  return (
    <label className="flex items-center gap-2 cursor-pointer">
      <input
        ref={inputRef}
        type="checkbox"
        checked={isMixed ? false : value}
        onChange={(e) => onChange(e.target.checked)}
        className="accent-accent"
      />
      {isMixed && <span className="text-label text-muted">mixed</span>}
    </label>
  );
}

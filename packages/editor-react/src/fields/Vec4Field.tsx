import type { TupleSchema, NumberSchema } from "@fnayr/ecs";
import { DraggableNumber } from "./DraggableNumber";
import type { MixedValue } from "./mixedValue";

type Props = {
  value: [
    number | MixedValue,
    number | MixedValue,
    number | MixedValue,
    number | MixedValue,
  ];
  schema: TupleSchema;
  onChange: (
    value: [
      number | MixedValue,
      number | MixedValue,
      number | MixedValue,
      number | MixedValue,
    ]
  ) => void;
  onDragStart?: () => void;
  onDragEnd?: () => void;
};

const LABELS = ["X", "Y", "Z", "W"];

export function Vec4Field({
  value,
  schema,
  onChange,
  onDragStart,
  onDragEnd,
}: Props) {
  return (
    <div className="flex gap-1">
      {LABELS.map((label, i) => {
        const itemSchema = schema.items[i] as NumberSchema;
        return (
          <DraggableNumber
            key={label}
            label={label}
            value={value[i]}
            schema={itemSchema}
            onDragStart={onDragStart}
            onDragEnd={onDragEnd}
            onChange={(v) => {
              const next = [...value] as [
                number | MixedValue,
                number | MixedValue,
                number | MixedValue,
                number | MixedValue,
              ];
              next[i] = v;
              onChange(next);
            }}
          />
        );
      })}
    </div>
  );
}

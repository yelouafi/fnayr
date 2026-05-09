import type { TupleSchema, NumberSchema } from "@fnayr/ecs";
import { DraggableNumber } from "./DraggableNumber";

type Props = {
  value: [number, number, number];
  schema: TupleSchema;
  onChange: (value: [number, number, number]) => void;
  onDragStart?: () => void;
  onDragEnd?: () => void;
};

const LABELS = ["X", "Y", "Z"];

export function Vec3Field({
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
              const next = [...value] as [number, number, number];
              next[i] = v;
              onChange(next);
            }}
          />
        );
      })}
    </div>
  );
}

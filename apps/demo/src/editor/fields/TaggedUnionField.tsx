import type {
  ObjectSchema,
  TaggedUnionSchema,
  SchemaLike,
} from "../../engine/schema";
import { getDefault } from "../../engine/schema";
import { SchemaField } from "./SchemaField";

type Props = {
  value: Record<string, unknown>;
  schema: TaggedUnionSchema;
  onChange: (value: Record<string, unknown>) => void;
};

function isAssetRefVariant(schema: SchemaLike | undefined): schema is ObjectSchema {
  return schema?.type === "object" && schema.meta?.kind === "assetRef";
}

export function TaggedUnionField({ value, schema, onChange }: Props) {
  const tagKey = schema.tag ?? "kind";
  const activeVariant = value[tagKey] as string;
  const variantSchema = schema.variants[activeVariant];
  const variantKeys = Object.keys(schema.variants);

  // Properties to render: everything in the variant except the tag field itself
  const fieldEntries = variantSchema
    ? Object.entries(variantSchema.properties).filter(([key]) => key !== tagKey)
    : [];

  function handleVariantChange(e: React.ChangeEvent<HTMLSelectElement>) {
    const newVariant = e.target.value;
    if (newVariant === activeVariant) return;
    const newSchema = schema.variants[newVariant];
    onChange(getDefault(newSchema) as Record<string, unknown>);
  }

  return (
    <div className="flex flex-col gap-2">
      <div>
        <div className="text-muted text-label mb-0.5 font-medium">{tagKey}</div>
        <select
          value={activeVariant}
          onChange={handleVariantChange}
          className="w-full bg-input text-primary text-body px-1.5 py-1 border border-subtle rounded cursor-pointer outline-none focus:border-focus hover:border-border"
        >
          {variantKeys.map((v) => (
            <option key={v} value={v}>
              {v}
            </option>
          ))}
        </select>
      </div>
      {isAssetRefVariant(variantSchema) ? (
        <SchemaField
          value={value}
          schema={variantSchema}
          onChange={(next) => onChange(next as Record<string, unknown>)}
        />
      ) : (
        fieldEntries.map(([key, propSchema]) => (
          <div key={key} data-schema-field={key}>
            <div className="text-muted text-label mb-0.5 font-medium">{key}</div>
            <SchemaField
              value={value[key]}
              schema={propSchema as SchemaLike}
              onChange={(v) => onChange({ ...value, [key]: v })}
            />
          </div>
        ))
      )}
    </div>
  );
}

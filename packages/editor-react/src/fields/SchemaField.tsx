import type {
  SchemaLike,
  TupleSchema,
  NumberSchema,
  ObjectSchema,
  EnumSchema,
  TaggedUnionSchema,
  OptionalSchema,
  LiteralSchema,
} from "@fnayr/ecs";
import { getDefault } from "@fnayr/ecs";
import { NumberField } from "./NumberField";
import { StringField } from "./StringField";
import { BooleanField } from "./BooleanField";
import { EnumField } from "./EnumField";
import { Vec3Field } from "./Vec3Field";
import { Vec4Field } from "./Vec4Field";
import { ColorField } from "./ColorField";
import { ObjectField } from "./ObjectField";
import { TagField } from "./TagField";
import { TaggedUnionField } from "./TaggedUnionField";
import { EulerField } from "./EulerField";
import { AssetRefField } from "./AssetRefField";
import { TextureSlotField, type TextureRef } from "./TextureSlotField";
import { containsMixedValue, isMixedValue } from "./mixedValue";

const assetRefLiteralTypes = new Set([
  "texture",
  "glb",
  "material",
  "videoClip",
  "audioClip",
]);

function literalAssetRefType(schema: SchemaLike): string | null {
  if (schema.type !== "object") return null;
  const typeProp = (schema as ObjectSchema).properties?.type;
  if (typeProp?.type !== "literal") return null;
  const value = (typeProp as LiteralSchema).value;
  return typeof value === "string" && assetRefLiteralTypes.has(value)
    ? value
    : null;
}

function isAssetRefSchema(schema: ObjectSchema): boolean {
  return schema.meta?.kind === "assetRef" || literalAssetRefType(schema) !== null;
}

function isTextureAssetRefSchema(schema: SchemaLike): boolean {
  return literalAssetRefType(schema) === "texture";
}

type Props = {
  value: unknown;
  schema: SchemaLike;
  onChange: (value: unknown) => void;
  onDragStart?: () => void;
  onDragEnd?: () => void;
};

function MixedReadout() {
  return (
    <span className="inline-flex min-h-6 items-center rounded border border-subtle bg-input px-1.5 py-0.5 font-mono text-body text-muted">
      mixed
    </span>
  );
}

export function SchemaField({
  value,
  schema,
  onChange,
  onDragStart,
  onDragEnd,
}: Props) {
  switch (schema.type) {
    case "number":
      return (
        <NumberField
          value={value as number}
          schema={schema as NumberSchema}
          onDragStart={onDragStart}
          onDragEnd={onDragEnd}
          onChange={onChange}
        />
      );

    case "string":
      return (
        <StringField
          value={value as string}
          onChange={onChange as (v: string) => void}
        />
      );

    case "boolean":
      return (
        <BooleanField
          value={value as boolean}
          onChange={onChange as (v: boolean) => void}
        />
      );

    case "enum":
      return (
        <EnumField
          value={value as string}
          schema={schema as EnumSchema}
          onChange={onChange as (v: string) => void}
        />
      );

    case "tag":
      return <TagField />;

    case "tuple": {
      const tupleSchema = schema as TupleSchema;
      const items = tupleSchema.items;

      // Color tuple (3 or 4 elements, detected via meta)
      if (tupleSchema.meta?.kind === "color") {
        if (isMixedValue(value) || containsMixedValue(value)) {
          return <MixedReadout />;
        }
        return (
          <ColorField
            value={value as number[]}
            schema={tupleSchema}
            onChange={onChange as (v: number[]) => void}
          />
        );
      }

      // 3-element numeric tuple → Vec3Field
      if (
        items.length === 3 &&
        items.every((item) => item.type === "number")
      ) {
        if (isMixedValue(value)) {
          return <MixedReadout />;
        }
        return (
          <Vec3Field
            value={value as [number, number, number]}
            schema={tupleSchema}
            onDragStart={onDragStart}
            onDragEnd={onDragEnd}
            onChange={onChange}
          />
        );
      }

      // 4-element numeric tuple
      if (
        items.length === 4 &&
        items.every((item) => item.type === "number")
      ) {
        if (isMixedValue(value)) {
          return <MixedReadout />;
        }
        if (tupleSchema.meta?.kind === "euler") {
          if (containsMixedValue(value)) {
            return <MixedReadout />;
          }
          return (
            <EulerField
              value={value as [number, number, number, number]}
              onDragStart={onDragStart}
              onDragEnd={onDragEnd}
              onChange={
                onChange as (v: [number, number, number, number]) => void
              }
            />
          );
        }
        return (
          <Vec4Field
            value={value as [number, number, number, number]}
            schema={tupleSchema}
            onDragStart={onDragStart}
            onDragEnd={onDragEnd}
            onChange={onChange}
          />
        );
      }

      // Generic tuple fallback
      const arr = value as unknown[];
      if (isMixedValue(value) || !Array.isArray(arr)) {
        return <MixedReadout />;
      }
      return (
        <div className="flex flex-col gap-1">
          {items.map((itemSchema, i) => (
            <div key={i} className="flex items-center gap-1">
              <span className="text-muted text-label w-4 text-right shrink-0">
                {i}
              </span>
              <SchemaField
                value={arr[i]}
                schema={itemSchema}
                onDragStart={onDragStart}
                onDragEnd={onDragEnd}
                onChange={(v) => {
                  const next = [...arr];
                  next[i] = v;
                  onChange(next);
                }}
              />
            </div>
          ))}
        </div>
      );
    }

    case "object": {
      const objSchema = schema as ObjectSchema;
      if (isMixedValue(value)) {
        return <MixedReadout />;
      }
      if (isAssetRefSchema(objSchema)) {
        if (containsMixedValue(value)) {
          return <MixedReadout />;
        }
        return (
          <AssetRefField
            value={value as Record<string, unknown>}
            schema={objSchema}
            onChange={onChange as (v: Record<string, unknown>) => void}
          />
        );
      }
      return (
        <ObjectField
          value={value as Record<string, unknown>}
          schema={objSchema}
          onDragStart={onDragStart}
          onDragEnd={onDragEnd}
          onChange={onChange as (v: Record<string, unknown>) => void}
        />
      );
    }

    case "taggedUnion":
      if (isMixedValue(value)) {
        return <MixedReadout />;
      }
      return (
        <TaggedUnionField
          value={value as Record<string, unknown>}
          schema={schema as TaggedUnionSchema}
          onChange={onChange as (v: Record<string, unknown>) => void}
        />
      );

    case "optional": {
      const optSchema = schema as OptionalSchema;
      if (isMixedValue(value)) {
        return <MixedReadout />;
      }
      const enabled = value !== undefined && value !== null;

      if (isTextureAssetRefSchema(optSchema.inner)) {
        return (
          <TextureSlotField
            value={value as TextureRef | undefined}
            onChange={onChange as (v: TextureRef | undefined) => void}
          />
        );
      }

      return (
        <div className="flex flex-col gap-1.5">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => {
                onChange(e.target.checked ? getDefault(optSchema.inner) : undefined);
              }}
            />
            <span className="text-muted text-label">
              {enabled ? "set" : "none"}
            </span>
          </label>
          {enabled && (
            <SchemaField
              value={value}
              schema={optSchema.inner}
              onDragStart={onDragStart}
              onDragEnd={onDragEnd}
              onChange={onChange}
            />
          )}
        </div>
      );
    }

    default:
      return (
        <span className="text-muted italic">
          {schema.type}
        </span>
      );
  }
}

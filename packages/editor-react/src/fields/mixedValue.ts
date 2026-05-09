export type MixedValue = {
  readonly __fnayrMixedValue: true;
};

export const MIXED_VALUE: MixedValue = Object.freeze({
  __fnayrMixedValue: true,
});

export function isMixedValue(value: unknown): value is MixedValue {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as MixedValue).__fnayrMixedValue === true
  );
}

export function containsMixedValue(value: unknown): boolean {
  if (isMixedValue(value)) {
    return true;
  }
  if (Array.isArray(value)) {
    return value.some(containsMixedValue);
  }
  if (typeof value === "object" && value !== null) {
    return Object.values(value).some(containsMixedValue);
  }
  return false;
}

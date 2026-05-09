import type { ReactNode } from "react";
import {
  Axis3d,
  Focus,
  Globe,
  Magnet,
  Move3d,
  Rotate3d,
  Scale3d,
} from "lucide-react";

export type ToolbarTransformMode = "translate" | "rotate" | "scale";
export type ToolbarTransformSpace = "world" | "local";
export type ToolbarTransformSnapState = Record<
  ToolbarTransformMode,
  number | null
>;
export type ToolbarTransformToolState = {
  mode: ToolbarTransformMode;
  space: ToolbarTransformSpace;
  snap: ToolbarTransformSnapState;
};

export type ToolbarSnapOption = {
  value: string;
  label: string;
  numericValue: number | null;
};

export type ToolbarTransformModeOption = {
  mode: ToolbarTransformMode;
  title: string;
  shortcut: string;
  icon: ReactNode;
};

export type ToolbarButtonProps = {
  onClick: () => void;
  disabled?: boolean;
  title: string;
  active?: boolean;
  testId?: string;
  children: ReactNode;
};

const transformIconProps = { size: 14, strokeWidth: 1.75 };

export const toolbarTransformModes: ToolbarTransformModeOption[] = [
  {
    mode: "translate",
    title: "Translate",
    shortcut: "W",
    icon: <Move3d {...transformIconProps} />,
  },
  {
    mode: "rotate",
    title: "Rotate",
    shortcut: "E",
    icon: <Rotate3d {...transformIconProps} />,
  },
  {
    mode: "scale",
    title: "Scale",
    shortcut: "R",
    icon: <Scale3d {...transformIconProps} />,
  },
];

export const toolbarSnapOptions: Record<
  ToolbarTransformMode,
  ToolbarSnapOption[]
> = {
  translate: [
    { value: "off", label: "Snap off", numericValue: null },
    { value: "0.25", label: "0.25u", numericValue: 0.25 },
    { value: "0.5", label: "0.5u", numericValue: 0.5 },
    { value: "1", label: "1u", numericValue: 1 },
  ],
  rotate: [
    { value: "off", label: "Snap off", numericValue: null },
    { value: "5", label: "5deg", numericValue: 5 },
    { value: "15", label: "15deg", numericValue: 15 },
    { value: "45", label: "45deg", numericValue: 45 },
  ],
  scale: [
    { value: "off", label: "Snap off", numericValue: null },
    { value: "0.1", label: "0.1x", numericValue: 0.1 },
    { value: "0.25", label: "0.25x", numericValue: 0.25 },
    { value: "0.5", label: "0.5x", numericValue: 0.5 },
  ],
};

export function toolbarButtonClassName(active = false): string {
  return `
        p-1.5 rounded text-secondary hover:text-primary hover:bg-surface
        disabled:opacity-30 disabled:cursor-default disabled:hover:bg-transparent disabled:hover:text-secondary
        cursor-pointer
        ${active ? "bg-accent-dim text-accent ring-1 ring-accent/40" : ""}
      `;
}

export function snapValueForMode(
  mode: ToolbarTransformMode,
  value: number | null
): string {
  if (value === null) {
    return "off";
  }

  const option = toolbarSnapOptions[mode].find(
    (candidate) => candidate.numericValue === value
  );
  return option?.value ?? "off";
}

export function snapNumberForOption(
  mode: ToolbarTransformMode,
  value: string
): number | null {
  return (
    toolbarSnapOptions[mode].find((option) => option.value === value)
      ?.numericValue ?? null
  );
}

export function ToolbarButton({
  onClick,
  disabled,
  title,
  active,
  testId,
  children,
}: ToolbarButtonProps) {
  return (
    <button
      type="button"
      data-testid={testId}
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-pressed={active}
      className={toolbarButtonClassName(active)}
    >
      {children}
    </button>
  );
}

export function ToolbarSeparator() {
  return <div className="w-px h-4 bg-subtle mx-0.5" />;
}

export function TransformToolbarControls({
  toolState,
  onModeChange,
  onToggleSpace,
  onSnapChange,
}: {
  toolState: ToolbarTransformToolState;
  onModeChange: (mode: ToolbarTransformMode) => void;
  onToggleSpace: () => void;
  onSnapChange: (mode: ToolbarTransformMode, value: number | null) => void;
}) {
  const activeSnapOptions = toolbarSnapOptions[toolState.mode];
  const activeSnapValue = snapValueForMode(
    toolState.mode,
    toolState.snap[toolState.mode]
  );

  return (
    <div
      data-testid="toolbar-center"
      className="flex items-center justify-center gap-0.5"
    >
      {toolbarTransformModes.map((item) => (
        <ToolbarButton
          key={item.mode}
          onClick={() => onModeChange(item.mode)}
          testId={`transform-mode-${item.mode}`}
          active={toolState.mode === item.mode}
          title={`${item.title} (${item.shortcut})`}
        >
          {item.icon}
        </ToolbarButton>
      ))}
      <ToolbarButton
        onClick={onToggleSpace}
        testId="transform-space-toggle"
        active={toolState.space === "local"}
        title={
          toolState.space === "world"
            ? "Transform space: World"
            : "Transform space: Local"
        }
      >
        {toolState.space === "world" ? (
          <Globe size={14} strokeWidth={1.75} />
        ) : (
          <Axis3d size={14} strokeWidth={1.75} />
        )}
      </ToolbarButton>
      <label className="flex h-7 items-center gap-1 rounded px-1 text-secondary">
        <Magnet size={13} strokeWidth={1.75} />
        <select
          data-testid="transform-snap-select"
          value={activeSnapValue}
          title={`Snap for ${toolState.mode}`}
          onChange={(e) =>
            onSnapChange(
              toolState.mode,
              snapNumberForOption(toolState.mode, e.target.value)
            )
          }
          className="h-6 w-[76px] bg-panel-alt text-label text-secondary border border-subtle rounded px-1 outline-none hover:border-border focus:border-focus cursor-pointer"
        >
          {activeSnapOptions.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

export function FocusSelectedToolbarButton({
  canFocus,
  onFocus,
}: {
  canFocus: boolean;
  onFocus: () => void;
}) {
  return (
    <ToolbarButton
      onClick={onFocus}
      disabled={!canFocus}
      title="Focus Selected (F)"
    >
      <Focus size={14} strokeWidth={1.75} />
    </ToolbarButton>
  );
}

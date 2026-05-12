import { useCallback, useState } from "react";

export type TransientPickerState = {
  open: boolean;
  query: string;
};

export const closedTransientPickerState: TransientPickerState = {
  open: false,
  query: "",
};

export function openTransientPickerState(): TransientPickerState {
  return { open: true, query: "" };
}

export function closeTransientPickerState(): TransientPickerState {
  return closedTransientPickerState;
}

export function setTransientPickerQuery(
  state: TransientPickerState,
  query: string
): TransientPickerState {
  return { ...state, query };
}

export function useTransientPickerState() {
  const [state, setState] = useState<TransientPickerState>(
    closedTransientPickerState
  );

  const openPicker = useCallback(() => {
    setState(openTransientPickerState());
  }, []);

  const closePicker = useCallback(() => {
    setState(closeTransientPickerState());
  }, []);

  const setPickerQuery = useCallback((query: string) => {
    setState((current) => setTransientPickerQuery(current, query));
  }, []);

  return {
    open: state.open,
    query: state.query,
    openPicker,
    closePicker,
    setPickerQuery,
  };
}

import { type Accessor, createSignal } from "solid-js"

export type DialogState<T> = {
  open: Accessor<boolean>
  value: Accessor<T>
  show: (value: T) => void
  setValue: (value: T) => void
  setOpen: (open: boolean) => void
  close: () => void
}

/**
 * Open state and payload for a dialog that keeps its last value visible
 * while the closing animation runs.
 */
export function createDialogState<T>(initial: T): DialogState<T> {
  const [open, setOpen] = createSignal(false)
  // Boxed so any payload type (including undefined or functions) stays
  // unambiguous with Solid 2.0's createSignal overloads.
  const [box, setBox] = createSignal({ current: initial })
  return {
    open,
    value: () => box().current,
    show: (next) => {
      setBox({ current: next })
      setOpen(true)
    },
    setValue: (next) => setBox({ current: next }),
    setOpen: (next) => setOpen(next),
    close: () => setOpen(false),
  }
}

import { type Accessor, createEffect, createSignal } from "solid-js"

/** Debounce a reactive text value (trimmed) before passing it into a query. */
export function createDebounced(
  source: Accessor<string>,
  delayMs = 200,
): Accessor<string> {
  const [debounced, setDebounced] = createSignal("")
  createEffect(
    () => source().trim(),
    (value) => {
      if (!value) {
        setDebounced("")
        return
      }
      const timer = setTimeout(() => setDebounced(value), delayMs)
      return () => clearTimeout(timer)
    },
  )
  return debounced
}

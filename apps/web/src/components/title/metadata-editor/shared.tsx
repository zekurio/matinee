import { cn } from "@matinee/ui/lib/utils"
import type { JSX } from "@solidjs/web"
import { Lock, LockOpen, Plus, X } from "lucide"
import {
  type Accessor,
  createSignal,
  createUniqueId,
  For,
  Show,
} from "solid-js"

import { tr } from "@/i18n"
import { Badge } from "@/kit/badge"
import { Button } from "@/kit/button"
import {
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/kit/dialog"
import { Icon } from "@/kit/icon"
import { Input } from "@/kit/input"
import { Spinner } from "@/kit/spinner"
import { Switch as Toggle } from "@/kit/switch"
import { Textarea } from "@/kit/textarea"

/** Whose metadata the editor edits: a title, one season, or one episode. */
export type MetadataOwner =
  | { kind: "title" }
  | { kind: "season"; season: number }
  | { kind: "episode"; season: number; episode: number; itemId: string }

export type FieldLocks<F extends string> = {
  fields: Accessor<F[]>
  isLocked: (field: F) => boolean
  autoLock: (field: F) => void
  toggle: (field: F) => void
  allLocked: Accessor<boolean>
  toggleAll: (lock: boolean) => void
}

/** Per-field lock state with auto-lock on edit unless manually unlocked. */
export function createFieldLocks<F extends string>(
  allFields: readonly F[],
  initial: readonly F[],
): FieldLocks<F> {
  const [lockedFields, setLockedFields] = createSignal<F[]>([...initial])
  const [manuallyUnlocked, setManuallyUnlocked] = createSignal<F[]>([])

  const isLocked = (field: F) => lockedFields().includes(field)

  const autoLock = (field: F) => {
    if (
      !lockedFields().includes(field) &&
      !manuallyUnlocked().includes(field)
    ) {
      setLockedFields((prev) => [...prev, field])
    }
  }

  const toggle = (field: F) => {
    if (lockedFields().includes(field)) {
      setLockedFields((prev) => prev.filter((item) => item !== field))
      setManuallyUnlocked((prev) =>
        prev.includes(field) ? prev : [...prev, field],
      )
    } else {
      setLockedFields((prev) => [...prev, field])
      setManuallyUnlocked((prev) => prev.filter((item) => item !== field))
    }
  }

  const allLocked = () =>
    allFields.every((field) => lockedFields().includes(field))

  const toggleAll = (lock: boolean) => {
    setLockedFields(lock ? [...allFields] : [])
    setManuallyUnlocked(lock ? [] : [...allFields])
  }

  return {
    fields: lockedFields,
    isLocked,
    autoLock,
    toggle,
    allLocked,
    toggleAll,
  }
}

/** Parse an optional integer input; empty returns null, invalid returns NaN. */
export function parseOptionalInt(raw: string): number | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  if (!/^-?\d+$/.test(trimmed)) return Number.NaN
  return Number(trimmed)
}

/** Parse an optional decimal rating (accepting dot or comma); empty returns null. */
export function parseOptionalFloat(raw: string): number | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  const normalized = trimmed.replace(",", ".")
  if (!/^\d+(?:\.\d+)?$/.test(normalized)) return Number.NaN
  return Number(normalized)
}

/** Small lock button beside a field's label. */
export function FieldLockButton(props: {
  locked: boolean
  label: string
  onToggle: () => void
}) {
  return (
    <button
      type="button"
      aria-pressed={props.locked ? "true" : "false"}
      aria-label={
        props.locked
          ? tr("title.editor.unlockField", { field: props.label })
          : tr("title.editor.lockField", { field: props.label })
      }
      title={
        props.locked
          ? tr("title.editor.fieldLockedHint")
          : tr("title.editor.fieldUnlockedHint")
      }
      onClick={() => props.onToggle()}
      class={cn(
        "focus-visible:ring-ring inline-flex size-6 shrink-0 items-center justify-center rounded-md transition-colors outline-none focus-visible:ring-2",
        props.locked
          ? "bg-primary/15 text-primary hover:bg-primary/20"
          : "text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground",
      )}
    >
      <Icon icon={props.locked ? Lock : LockOpen} class="size-3.5" />
    </button>
  )
}

/** Label + per-field lock toggle wrapping one control. */
export function LockedField(props: {
  id: string
  label: string
  locked: boolean
  onToggleLock: () => void
  class?: string
  children: JSX.Element
}) {
  return (
    <div class={cn("flex flex-col gap-1.5", props.class)}>
      <div class="flex items-center justify-between gap-2">
        <label
          for={props.id}
          class="text-muted-foreground text-13px leading-5 font-medium"
        >
          {props.label}
        </label>
        <FieldLockButton
          locked={props.locked}
          label={props.label}
          onToggle={props.onToggleLock}
        />
      </div>
      {props.children}
    </div>
  )
}

/** Text input wrapped in a {@link LockedField}. */
export function LockedTextInput(props: {
  id: string
  label: string
  value: string
  locked: boolean
  onToggleLock: () => void
  onValueChange: (value: string) => void
  placeholder?: string
  inputmode?: "numeric" | "decimal"
  class?: string
}) {
  return (
    <LockedField
      id={props.id}
      label={props.label}
      locked={props.locked}
      onToggleLock={props.onToggleLock}
      class={props.class}
    >
      <Input
        id={props.id}
        inputmode={props.inputmode}
        value={props.value}
        placeholder={props.placeholder}
        onValueChange={props.onValueChange}
      />
    </LockedField>
  )
}

/** Textarea wrapped in a {@link LockedField}. */
export function LockedTextarea(props: {
  id: string
  label: string
  value: string
  rows: number
  locked: boolean
  onToggleLock: () => void
  onValueChange: (value: string) => void
}) {
  return (
    <LockedField
      id={props.id}
      label={props.label}
      locked={props.locked}
      onToggleLock={props.onToggleLock}
    >
      <Textarea
        id={props.id}
        rows={props.rows}
        class="max-h-56 overflow-y-auto"
        value={props.value}
        onValueChange={props.onValueChange}
      />
    </LockedField>
  )
}

/** Chip list editor for genres, studios, or tags. */
export function TagChipsEditor(props: {
  id: string
  label: string
  placeholder: string
  values: readonly string[]
  locked: boolean
  onToggleLock: () => void
  onChange: (next: string[]) => void
}) {
  const [draft, setDraft] = createSignal("")

  const add = () => {
    const parts = draft()
      .split(",")
      .map((part) => part.trim())
      .filter((part) => part.length > 0)
    if (parts.length === 0) return
    const next = [...props.values]
    for (const part of parts) {
      if (!next.includes(part)) next.push(part)
    }
    props.onChange(next)
    setDraft("")
  }

  const remove = (target: string) => {
    props.onChange(props.values.filter((value) => value !== target))
  }

  return (
    <LockedField
      id={props.id}
      label={props.label}
      locked={props.locked}
      onToggleLock={props.onToggleLock}
    >
      <div class="flex flex-col gap-2">
        <Show when={props.values.length > 0}>
          <div class="flex flex-wrap gap-1.5">
            <For each={props.values}>
              {(tag) => (
                <Badge
                  variant="secondary"
                  class="h-7 gap-1 pr-1 pl-2.5 text-xs"
                >
                  <span>{tag}</span>
                  <button
                    type="button"
                    aria-label={tr("title.editor.removeItem", { name: tag })}
                    onClick={() => remove(tag)}
                    class="hover:bg-foreground/10 grid size-4 place-items-center rounded-full"
                  >
                    <Icon icon={X} class="size-3" />
                  </button>
                </Badge>
              )}
            </For>
          </div>
        </Show>
        <div class="flex gap-2">
          <Input
            id={props.id}
            value={draft()}
            placeholder={props.placeholder}
            onValueChange={setDraft}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault()
                add()
              }
            }}
          />
          <Button
            type="button"
            variant="secondary"
            disabled={!draft().trim()}
            onClick={add}
          >
            <Icon icon={Plus} />
            {tr("title.editor.add")}
          </Button>
        </div>
      </div>
    </LockedField>
  )
}

/** Title header for the metadata editor dialog. */
export function EditorHeader(props: { title: string; description: string }) {
  return (
    <DialogHeader class="shrink-0 border-b px-6 py-4">
      <div class="min-w-0">
        <DialogTitle class="text-lg leading-7 font-semibold">
          {props.title}
        </DialogTitle>
        <DialogDescription class="mt-0.5 truncate">
          {props.description}
        </DialogDescription>
      </div>
    </DialogHeader>
  )
}

/** "Lock all" switch and lock count badge, kept clear of the close button. */
export function LockAllControl(props: {
  allLocked: boolean
  lockedCount: number
  onToggleAll: (locked: boolean) => void
}) {
  const switchId = createUniqueId()
  return (
    <div class="flex shrink-0 items-center gap-2.5">
      <Show when={props.lockedCount > 0}>
        <Badge variant="secondary">
          {tr("title.editor.lockedCount", { count: props.lockedCount })}
        </Badge>
      </Show>
      <label
        for={switchId}
        class="text-muted-foreground text-13px cursor-pointer whitespace-nowrap"
      >
        {tr("title.editor.lockAll")}
      </label>
      <Toggle
        id={switchId}
        size="sm"
        checked={props.allLocked}
        onCheckedChange={(checked) => props.onToggleAll(checked)}
      />
    </div>
  )
}

/** Shared Cancel + Save footer for metadata editor forms. */
export function EditorFooter(props: { pending: boolean; onClose: () => void }) {
  return (
    <DialogFooter class="mx-0 mb-0 shrink-0 gap-2 border-t px-6 py-4 sm:justify-end">
      <Button
        type="button"
        variant="ghost"
        disabled={props.pending}
        onClick={() => props.onClose()}
      >
        {tr("common.cancel")}
      </Button>
      <Button type="submit" disabled={props.pending}>
        <Show when={props.pending}>
          <Spinner />
        </Show>
        {tr("title.editor.save")}
      </Button>
    </DialogFooter>
  )
}

import type { ProviderGroup } from "@matinee/contracts"
import { Plus } from "lucide"
import { createMemo, createSignal, For, Show } from "solid-js"

import { tr } from "@/i18n"
import {
  Combobox,
  ComboboxChip,
  ComboboxChips,
  ComboboxChipsInput,
  ComboboxContent,
  ComboboxCreate,
  ComboboxItem,
  ComboboxList,
} from "@/kit/combobox"
import { Icon } from "@/kit/icon"

/** Deduplicate trimmed group names without regard to case, keeping first spelling. */
function normalizeGroups(values: readonly string[]): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const raw of values) {
    const trimmed = raw.trim()
    if (!trimmed) continue
    const key = trimmed.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    result.push(trimmed)
  }
  return result
}

/**
 * Multi-tag picker for OIDC provider group names: shows known groups from linked
 * accounts as suggestions and accepts free-text names via Enter, comma, or the
 * create option.
 */
export function ProviderGroupsPicker(props: {
  id: string
  value: readonly string[]
  suggestions: readonly ProviderGroup[]
  placeholder?: string
  invalid?: boolean
  onChange: (next: string[]) => void
  onBlur?: () => void
}) {
  const [query, setQuery] = createSignal("")

  const options = createMemo<readonly ProviderGroup[]>(() => {
    const known = new Set<string>()
    const merged: ProviderGroup[] = []
    for (const entry of props.suggestions) {
      const key = entry.name.trim().toLowerCase()
      if (!key || known.has(key)) continue
      known.add(key)
      merged.push(entry)
    }
    for (const selected of props.value) {
      const key = selected.trim().toLowerCase()
      if (!key || known.has(key)) continue
      known.add(key)
      merged.push({ name: selected, accounts: 0 })
    }
    return merged
  })

  const addText = (raw: string) => {
    const parts = raw
      .split(",")
      .map((part) => part.trim())
      .filter((part) => part.length > 0 && part.length <= 256)
    if (parts.length === 0) return
    const next = normalizeGroups([...props.value, ...parts])
    props.onChange(next)
    setQuery("")
  }

  return (
    <Combobox
      multiple
      value={[...props.value]}
      onValueChange={(next) => props.onChange(normalizeGroups(next))}
      query={query()}
      onQueryChange={setQuery}
    >
      <ComboboxChips>
        <For each={props.value} keyed={(name) => name}>
          {(name) => <ComboboxChip value={name()} label={name()} />}
        </For>
        <ComboboxChipsInput
          id={props.id}
          aria-invalid={props.invalid ? "true" : undefined}
          placeholder={props.value.length > 0 ? undefined : props.placeholder}
          autocomplete="off"
          spellcheck={false}
          maxlength={256}
          onBlur={() => {
            if (query().trim()) addText(query())
            props.onBlur?.()
          }}
          onKeyDown={(event) => {
            if (event.key === ",") {
              event.preventDefault()
              addText(query())
            }
          }}
        />
      </ComboboxChips>
      <Show when={options().length > 0 || query().trim().length > 0}>
        <ComboboxContent class="has-data-empty:hidden">
          <ComboboxList>
            <For each={options()} keyed={(item) => item.name}>
              {(item) => (
                <ComboboxItem value={item().name} label={item().name}>
                  <span class="min-w-0 flex-1 truncate">{item().name}</span>
                  <Show when={item().accounts > 0}>
                    <span class="text-muted-foreground shrink-0 text-xs">
                      {tr("access.group.providerAccounts", {
                        count: item().accounts,
                      })}
                    </span>
                  </Show>
                </ComboboxItem>
              )}
            </For>
            <ComboboxCreate
              onCreate={(text) => {
                addText(text)
              }}
            >
              <Icon icon={Plus} />
              <span class="truncate">
                {tr("access.group.addProviderGroup", {
                  name: query().trim(),
                })}
              </span>
            </ComboboxCreate>
          </ComboboxList>
        </ComboboxContent>
      </Show>
    </Combobox>
  )
}

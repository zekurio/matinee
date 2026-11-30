import type { ParentalPolicy } from "@matinee/contracts"
import { useQuery } from "@tanstack/solid-query"
import { Plus, X } from "lucide"
import { createMemo, createSignal, createUniqueId, For, Show } from "solid-js"

import { tr } from "@/i18n"
import { Badge } from "@/kit/badge"
import { Button } from "@/kit/button"
import { Icon } from "@/kit/icon"
import { Input } from "@/kit/input"
import { formatRegion } from "@/lib/format"
import { orpc } from "@/lib/rpc"

import { SelectRow, SwitchRow } from "./setting-controls"
import { SettingRow, SettingRows } from "./settings-panel"

const ANY_RATING = "__any__"

/** Standard certification ladders by country, matching the server's ordering. */
const COUNTRY_RATINGS = new Map<string, readonly string[]>([
  ["US", ["G", "PG", "PG-13", "R", "NC-17"]],
  ["DE", ["0", "6", "12", "16", "18"]],
  ["GB", ["U", "PG", "12A", "12", "15", "18", "R18"]],
  ["CA", ["G", "PG", "14A", "18A", "R", "A"]],
  ["AU", ["G", "PG", "M", "MA15+", "R18+", "X18+"]],
  ["FR", ["U", "10", "12", "16", "18"]],
  ["JP", ["G", "PG12", "R15+", "R18+"]],
])

const DEFAULT_COUNTRIES: readonly string[] = [
  "US",
  "DE",
  "GB",
  "CA",
  "AU",
  "FR",
  "JP",
]

export function emptyParentalPolicy(): ParentalPolicy {
  return {
    maxContentRating: null,
    blockUnratedMovies: false,
    blockUnratedShows: false,
    blockedTags: [],
    allowedTags: [],
  }
}

export function cloneParentalPolicy(
  policy: ParentalPolicy | null | undefined,
): ParentalPolicy {
  if (!policy) return emptyParentalPolicy()
  return {
    maxContentRating: policy.maxContentRating
      ? { ...policy.maxContentRating }
      : null,
    blockUnratedMovies: policy.blockUnratedMovies,
    blockUnratedShows: policy.blockUnratedShows,
    blockedTags: [...policy.blockedTags],
    allowedTags: [...policy.allowedTags],
  }
}

export function hasParentalRestrictions(
  policy: ParentalPolicy | null | undefined,
): boolean {
  if (!policy) return false
  return (
    policy.maxContentRating !== null ||
    policy.blockUnratedMovies ||
    policy.blockUnratedShows ||
    policy.blockedTags.length > 0 ||
    policy.allowedTags.length > 0
  )
}

export function normalizeParentalPolicy(
  policy: ParentalPolicy | null | undefined,
): ParentalPolicy | null {
  if (!policy || !hasParentalRestrictions(policy)) return null
  return {
    maxContentRating: policy.maxContentRating
      ? {
          country: policy.maxContentRating.country.trim().toUpperCase(),
          rating: policy.maxContentRating.rating.trim(),
        }
      : null,
    blockUnratedMovies: policy.blockUnratedMovies,
    blockUnratedShows: policy.blockUnratedShows,
    blockedTags: policy.blockedTags
      .map((tag) => tag.trim())
      .filter((tag) => tag.length > 0),
    allowedTags: policy.allowedTags
      .map((tag) => tag.trim())
      .filter((tag) => tag.length > 0),
  }
}

/**
 * Editable parental controls fields: max content rating (country + rating),
 * unrated movie/show toggles, and blocked/allowed custom tag lists.
 */
export function ParentalControlsFields(props: {
  value: ParentalPolicy
  onChange: (next: ParentalPolicy) => void
  disabled?: boolean
}) {
  const filterOptions = useQuery(() =>
    orpc.titles.filterOptions.queryOptions({ input: {} }),
  )

  const defaultCountry = createMemo(() => {
    const saved = props.value.maxContentRating?.country
    if (saved) return saved
    const first = filterOptions.isSuccess
      ? filterOptions.data.ratings[0]?.country
      : undefined
    return first ?? "US"
  })

  const [selectedCountry, setSelectedCountry] = createSignal<string | null>(
    null,
  )
  const country = () =>
    props.value.maxContentRating?.country ??
    selectedCountry() ??
    defaultCountry()

  const countryOptions = createMemo(() => {
    const list = new Set<string>(DEFAULT_COUNTRIES)
    if (filterOptions.isSuccess) {
      for (const system of filterOptions.data.ratings) {
        list.add(system.country.toUpperCase())
      }
    }
    const current = country().toUpperCase()
    if (current) list.add(current)
    return [...list]
  })

  const ratingOptions = createMemo(() => {
    const code = country().toUpperCase()
    const list: string[] = []
    const seen = new Set<string>()
    const push = (rating: string) => {
      if (!seen.has(rating)) {
        seen.add(rating)
        list.push(rating)
      }
    }
    const builtin = COUNTRY_RATINGS.get(code)
    if (builtin) {
      for (const rating of builtin) push(rating)
    }
    if (filterOptions.isSuccess) {
      for (const system of filterOptions.data.ratings) {
        if (system.country.toUpperCase() === code) {
          for (const entry of system.ratings) push(entry.rating)
        }
      }
    }
    const current = props.value.maxContentRating?.rating
    if (current && props.value.maxContentRating?.country === code) {
      push(current)
    }
    return [ANY_RATING, ...list]
  })

  const knownTags = createMemo(() =>
    filterOptions.isSuccess
      ? filterOptions.data.tags.map((tag) => tag.name)
      : [],
  )

  return (
    <SettingRows>
      <SelectRow
        title={tr("access.parental.country")}
        layout="side"
        disabled={props.disabled}
        options={countryOptions()}
        value={country()}
        labelOf={(code) => `${formatRegion(code)} (${code})`}
        onChange={(nextCountry) => {
          setSelectedCountry(nextCountry)
          if (props.value.maxContentRating) {
            const ladder = COUNTRY_RATINGS.get(nextCountry)
            const firstRating = ladder?.[0]
            props.onChange({
              ...props.value,
              maxContentRating: firstRating
                ? { country: nextCountry, rating: firstRating }
                : null,
            })
          }
        }}
      />
      <SelectRow
        title={tr("access.parental.maxRating")}
        layout="side"
        disabled={props.disabled}
        options={ratingOptions()}
        value={props.value.maxContentRating?.rating ?? ANY_RATING}
        labelOf={(option) =>
          option === ANY_RATING ? tr("access.parental.anyRating") : option
        }
        onChange={(option) =>
          props.onChange({
            ...props.value,
            maxContentRating:
              option === ANY_RATING
                ? null
                : { country: country(), rating: option },
          })
        }
      />
      <SwitchRow
        title={tr("access.parental.blockUnratedMovies")}
        disabled={props.disabled}
        checked={props.value.blockUnratedMovies}
        onChange={(checked) =>
          props.onChange({ ...props.value, blockUnratedMovies: checked })
        }
      />
      <SwitchRow
        title={tr("access.parental.blockUnratedShows")}
        disabled={props.disabled}
        checked={props.value.blockUnratedShows}
        onChange={(checked) =>
          props.onChange({ ...props.value, blockUnratedShows: checked })
        }
      />
      <TagListSetting
        title={tr("access.parental.blockedTags")}
        hint={tr("access.parental.blockedTagsHint")}
        placeholder={tr("access.parental.blockedTagsPlaceholder")}
        values={props.value.blockedTags}
        suggestions={knownTags()}
        disabled={props.disabled}
        onChange={(blockedTags) =>
          props.onChange({ ...props.value, blockedTags })
        }
      />
      <TagListSetting
        title={tr("access.parental.allowedTags")}
        hint={tr("access.parental.allowedTagsHint")}
        placeholder={tr("access.parental.allowedTagsPlaceholder")}
        values={props.value.allowedTags}
        suggestions={knownTags()}
        disabled={props.disabled}
        onChange={(allowedTags) =>
          props.onChange({ ...props.value, allowedTags })
        }
      />
    </SettingRows>
  )
}

function TagListSetting(props: {
  title: string
  hint: string
  placeholder: string
  values: readonly string[]
  suggestions: readonly string[]
  disabled?: boolean
  onChange: (next: string[]) => void
}) {
  const [draft, setDraft] = createSignal("")
  const listId = createUniqueId()

  const add = () => {
    const parts = draft()
      .split(",")
      .map((part) => part.trim())
      .filter((part) => part.length > 0)
    if (parts.length === 0) return
    const existing = new Set(props.values.map((tag) => tag.toLowerCase()))
    const next = [...props.values]
    for (const part of parts) {
      if (!existing.has(part.toLowerCase())) {
        existing.add(part.toLowerCase())
        next.push(part)
      }
    }
    props.onChange(next)
    setDraft("")
  }

  const remove = (target: string) => {
    props.onChange(props.values.filter((tag) => tag !== target))
  }

  return (
    <SettingRow title={props.title} layout="stack" hint={props.hint}>
      {(ids) => (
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
                      disabled={props.disabled}
                      aria-label={tr("access.parental.removeTag", { tag })}
                      onClick={() => remove(tag)}
                      class="hover:bg-foreground/10 grid size-4 place-items-center rounded-full disabled:opacity-50"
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
              id={ids.controlId}
              list={props.suggestions.length > 0 ? listId : undefined}
              value={draft()}
              disabled={props.disabled}
              placeholder={props.placeholder}
              onValueChange={setDraft}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault()
                  add()
                }
              }}
            />
            <Show when={props.suggestions.length > 0}>
              <datalist id={listId}>
                <For each={props.suggestions}>
                  {(tag) => <option value={tag} />}
                </For>
              </datalist>
            </Show>
            <Button
              type="button"
              variant="secondary"
              disabled={props.disabled || !draft().trim()}
              onClick={add}
            >
              <Icon icon={Plus} />
              {tr("access.parental.addTag")}
            </Button>
          </div>
        </div>
      )}
    </SettingRow>
  )
}

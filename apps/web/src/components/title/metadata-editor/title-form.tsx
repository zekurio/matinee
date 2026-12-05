import {
  CREDIT_KINDS,
  type CreditKind,
  EPISODE_ORDERS,
  type EpisodeOrder,
  TITLE_LOCKABLE_FIELDS,
  TITLE_STATUSES,
  type Title,
  type TitleCreditInput,
  type TitleLockableField,
  TitleMetadataUpdate,
  type TitleStatus,
  type TitleTrailerInput,
} from "@matinee/contracts"
import { cn } from "@matinee/ui/lib/utils"
import { useMutation, useQueryClient } from "@tanstack/solid-query"
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide"
import { createSignal, For, Show, untrack } from "solid-js"

import { FormAlert } from "@/components/form-alert"
import { invalidateTitleData } from "@/components/identify-dialog"
import { tr, translateKnown } from "@/i18n"
import { Button } from "@/kit/button"
import { Icon } from "@/kit/icon"
import { Input } from "@/kit/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/kit/select"
import { toast } from "@/kit/toast"
import { client, errorMessage } from "@/lib/rpc"

import {
  createFieldLocks,
  EditorFooter,
  EditorHeader,
  FieldLockButton,
  LockAllControl,
  LockedField,
  LockedTextarea,
  LockedTextInput,
  parseOptionalFloat,
  parseOptionalInt,
  TagChipsEditor,
} from "./shared"

type TitleTab = "general" | "tags" | "credits"
type PairEntry = { id: number; key: string; value: string }
type TrailerEntry = { id: number; url: string; name: string; language: string }
type CreditEntry = {
  id: number
  kind: CreditKind
  name: string
  role: string
  tmdbId: string | null
}

function statusLabel(status: TitleStatus | "none"): string {
  switch (status) {
    case "continuing":
      return tr("metadata.status.continuing")
    case "ended":
      return tr("metadata.status.ended")
    case "unreleased":
      return tr("metadata.status.unreleased")
    case "none":
      return tr("title.editor.statusNone")
  }
}

function episodeOrderLabel(order: EpisodeOrder): string {
  switch (order) {
    case "aired":
      return tr("title.editor.episodeOrder.aired")
    case "dvd":
      return tr("title.editor.episodeOrder.dvd")
    case "absolute":
      return tr("title.editor.episodeOrder.absolute")
  }
}

function creditKindLabel(kind: CreditKind): string {
  switch (kind) {
    case "actor":
      return tr("title.editor.creditKind.actor")
    case "creator":
      return tr("title.editor.creditKind.creator")
    case "director":
      return tr("title.editor.creditKind.director")
    case "writer":
      return tr("title.editor.creditKind.writer")
  }
}

/** Editable list of key/value pairs (content ratings by country, external IDs). */
function PairListEditor(props: {
  title: string
  lockLabel: string
  locked: boolean
  onToggleLock: () => void
  entries: readonly PairEntry[]
  keyPlaceholder: string
  keyAriaLabel: string
  keyClass: string
  keyMaxLength?: number
  keyTransform?: (value: string) => string
  valuePlaceholder: string
  valueAriaLabel: string
  valueClass?: string
  addLabel: string
  onChangeKey: (id: number, value: string) => void
  onChangeValue: (id: number, value: string) => void
  onRemove: (id: number) => void
  onAdd: () => void
}) {
  return (
    <div class="flex flex-col gap-2">
      <div class="flex items-center justify-between gap-2">
        <span class="text-muted-foreground text-13px leading-5 font-medium">
          {props.title}
        </span>
        <FieldLockButton
          locked={props.locked}
          label={props.lockLabel}
          onToggle={props.onToggleLock}
        />
      </div>
      <div class="flex flex-col gap-2">
        <For each={props.entries} keyed={(entry) => entry.id}>
          {(entry) => (
            <div class="flex items-center gap-2">
              <Input
                value={entry().key}
                placeholder={props.keyPlaceholder}
                aria-label={props.keyAriaLabel}
                maxlength={props.keyMaxLength}
                class={props.keyClass}
                onValueChange={(value) =>
                  props.onChangeKey(
                    entry().id,
                    props.keyTransform ? props.keyTransform(value) : value,
                  )
                }
              />
              <Input
                value={entry().value}
                placeholder={props.valuePlaceholder}
                aria-label={props.valueAriaLabel}
                class={cn("text-13px min-w-0 flex-1", props.valueClass)}
                onValueChange={(value) =>
                  props.onChangeValue(entry().id, value)
                }
              />
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={tr("title.editor.remove")}
                onClick={() => props.onRemove(entry().id)}
              >
                <Icon icon={Trash2} />
              </Button>
            </div>
          )}
        </For>
        <Button
          type="button"
          variant="outline"
          size="sm"
          class="self-start"
          onClick={() => props.onAdd()}
        >
          <Icon icon={Plus} />
          {props.addLabel}
        </Button>
      </div>
    </div>
  )
}

export function TitleMetadataForm(props: {
  title: Title
  name: string
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const seed = untrack(() => props.title)

  const [tab, setTab] = createSignal<TitleTab>("general")
  const [error, setError] = createSignal<string | null>(null)

  const [name, setName] = createSignal(seed.name)
  const [sortNameValue, setSortNameValue] = createSignal(seed.sortName)
  const [originalName, setOriginalName] = createSignal(seed.originalName ?? "")
  const [originalLanguage, setOriginalLanguage] = createSignal(
    seed.originalLanguage ?? "",
  )
  const [tagline, setTagline] = createSignal(seed.tagline ?? "")
  const [overview, setOverview] = createSignal(seed.overview ?? "")
  const [year, setYear] = createSignal(
    seed.year !== null ? String(seed.year) : "",
  )
  const [releaseDate, setReleaseDate] = createSignal(seed.releaseDate ?? "")
  const [runtimeMinutes, setRuntimeMinutes] = createSignal(
    seed.runtimeMinutes !== null ? String(seed.runtimeMinutes) : "",
  )
  const [contentRating, setContentRating] = createSignal(
    seed.contentRating ?? "",
  )
  const [rating, setRating] = createSignal(
    seed.rating !== null ? String(seed.rating) : "",
  )
  const [status, setStatus] = createSignal<TitleStatus | "none">(
    seed.status ?? "none",
  )
  const [episodeOrder, setEpisodeOrder] = createSignal<EpisodeOrder>(
    seed.episodeOrder ?? "aired",
  )
  const [genres, setGenres] = createSignal<string[]>([...seed.genres])
  const [studios, setStudios] = createSignal<string[]>([...seed.studios])
  const [tags, setTags] = createSignal<string[]>([...seed.tags])

  let nextRowId = 1
  const rowId = () => nextRowId++
  const [externalIds, setExternalIds] = createSignal<PairEntry[]>(
    Object.entries(seed.externalIds).map(([key, value]) => ({
      id: rowId(),
      key,
      value,
    })),
  )
  const [contentRatings, setContentRatings] = createSignal<PairEntry[]>(
    Object.entries(seed.contentRatings)
      .toSorted(([a], [b]) => a.localeCompare(b))
      .map(([key, value]) => ({ id: rowId(), key, value })),
  )
  const [trailers, setTrailers] = createSignal<TrailerEntry[]>(
    seed.trailers.map((entry) => ({
      id: rowId(),
      url: entry.url,
      name: entry.name ?? "",
      language: entry.language ?? "",
    })),
  )
  const [credits, setCredits] = createSignal<CreditEntry[]>(
    seed.credits.map((entry) => ({
      id: rowId(),
      kind: entry.kind,
      name: entry.name,
      role: entry.role ?? "",
      tmdbId: entry.tmdbId,
    })),
  )

  const locks = createFieldLocks<TitleLockableField>(
    TITLE_LOCKABLE_FIELDS,
    seed.lockedFields,
  )

  const save = useMutation(() => ({
    mutationFn: (payload: TitleMetadataUpdate) => client.titles.update(payload),
    onSuccess: async (updated: Title) => {
      await invalidateTitleData(queryClient)
      toast.success(tr("title.editor.saved", { name: updated.name }))
      props.onClose()
    },
    onError: (cause: Error) => {
      setError(errorMessage(cause))
    },
  }))

  const submit = (event: SubmitEvent) => {
    event.preventDefault()
    setError(null)

    const parsedYear = parseOptionalInt(year())
    if (parsedYear !== null && Number.isNaN(parsedYear)) {
      setError(
        tr("title.editor.invalidNumber", { field: tr("title.editor.year") }),
      )
      return
    }
    const parsedRuntime = parseOptionalInt(runtimeMinutes())
    if (parsedRuntime !== null && Number.isNaN(parsedRuntime)) {
      setError(
        tr("title.editor.invalidNumber", {
          field: tr("title.editor.runtime"),
        }),
      )
      return
    }
    const parsedRating = parseOptionalFloat(rating())
    if (parsedRating !== null && Number.isNaN(parsedRating)) {
      setError(
        tr("title.editor.invalidNumber", { field: tr("title.editor.rating") }),
      )
      return
    }

    const externalMap = Object.fromEntries(
      externalIds()
        .map((entry) => [entry.key.trim().toLowerCase(), entry.value.trim()])
        .filter(([k, v]) => Boolean(k) && Boolean(v)),
    )
    const ratingsMap = Object.fromEntries(
      contentRatings()
        .map((entry) => [entry.key.trim().toUpperCase(), entry.value.trim()])
        .filter(([code, val]) => Boolean(code) && Boolean(val)),
    )

    const trailerInputs: TitleTrailerInput[] = trailers()
      .filter((entry) => entry.url.trim().length > 0)
      .map((entry) => ({
        url: entry.url.trim(),
        name: entry.name.trim() || null,
        language: entry.language.trim() || null,
      }))

    const creditInputs: TitleCreditInput[] = credits()
      .filter((entry) => entry.name.trim().length > 0)
      .map((entry) => ({
        kind: entry.kind,
        name: entry.name.trim(),
        role: entry.role.trim() || null,
        tmdbId: entry.tmdbId,
      }))

    const trimmedSort = sortNameValue().trim()
    const payload = {
      id: seed.id,
      name: name().trim(),
      sortName: trimmedSort ? trimmedSort : null,
      originalName: originalName().trim() || null,
      originalLanguage: originalLanguage().trim() || null,
      year: parsedYear,
      overview: overview().trim() || null,
      tagline: tagline().trim() || null,
      genres: genres(),
      studios: studios(),
      tags: tags(),
      contentRating: contentRating().trim() || null,
      contentRatings: ratingsMap,
      rating: parsedRating,
      releaseDate: releaseDate().trim() || null,
      status:
        seed.kind === "show"
          ? status() === "none"
            ? null
            : status()
          : undefined,
      episodeOrder: seed.kind === "show" ? episodeOrder() : undefined,
      runtimeMinutes: parsedRuntime,
      trailers: trailerInputs,
      externalIds: externalMap,
      credits: creditInputs,
      lockedFields: locks.fields(),
    }

    const checked = TitleMetadataUpdate.safeParse(payload)
    if (!checked.success) {
      const message = checked.error.issues[0]?.message
      setError(
        message ? translateKnown(message) : tr("title.editor.checkFields"),
      )
      return
    }
    save.mutate(checked.data)
  }

  const statusOptions = [
    { value: "none" as const, label: statusLabel("none") },
    ...TITLE_STATUSES.map((value) => ({ value, label: statusLabel(value) })),
  ]
  const episodeOrderOptions = EPISODE_ORDERS.map((value) => ({
    value,
    label: episodeOrderLabel(value),
  }))
  const creditKindOptions = CREDIT_KINDS.map((value) => ({
    value,
    label: creditKindLabel(value),
  }))
  const tabs: { id: TitleTab; label: string }[] = [
    { id: "general", label: tr("title.editor.tab.general") },
    { id: "tags", label: tr("title.editor.tab.tags") },
    { id: "credits", label: tr("title.editor.tab.credits") },
  ]

  const moveCredit = (index: number, delta: -1 | 1) => {
    const list = [...credits()]
    const target = index + delta
    const current = list[index]
    const other = list[target]
    if (!current || !other) return
    list[index] = other
    list[target] = current
    setCredits(list)
    locks.autoLock("credits")
  }

  const updatePair = (
    setter: typeof setContentRatings,
    lockField: TitleLockableField,
    id: number,
    patch: Partial<PairEntry>,
  ) => {
    setter((prev) =>
      prev.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    )
    locks.autoLock(lockField)
  }

  return (
    <form class="flex min-h-0 flex-1 flex-col" onSubmit={submit}>
      <EditorHeader title={tr("title.editor.title")} description={props.name} />

      <div class="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-6 py-2">
        <div
          role="tablist"
          aria-label={tr("title.editor.tabs")}
          class="flex gap-1"
        >
          <For each={tabs}>
            {(item) => (
              <button
                type="button"
                role="tab"
                aria-selected={tab() === item.id ? "true" : "false"}
                onClick={() => setTab(item.id)}
                class={cn(
                  "focus-visible:ring-ring rounded-md px-3 py-1.5 text-sm font-medium transition-colors outline-none focus-visible:ring-2",
                  tab() === item.id
                    ? "bg-foreground/10 text-foreground"
                    : "text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground",
                )}
              >
                {item.label}
              </button>
            )}
          </For>
        </div>
        <LockAllControl
          allLocked={locks.allLocked()}
          lockedCount={locks.fields().length}
          onToggleAll={locks.toggleAll}
        />
      </div>

      <div class="min-h-0 flex-1 overflow-y-auto px-6 py-5">
        <div class="flex flex-col gap-4">
          <Show when={error()}>
            {(message) => <FormAlert message={message()} />}
          </Show>

          <Show when={tab() === "general"}>
            <div class="grid gap-4 sm:grid-cols-2">
              <LockedTextInput
                id="meta-name"
                label={tr("title.editor.name")}
                value={name()}
                locked={locks.isLocked("name")}
                onToggleLock={() => locks.toggle("name")}
                onValueChange={(value) => {
                  setName(value)
                  locks.autoLock("name")
                }}
              />
              <LockedTextInput
                id="meta-sort-name"
                label={tr("title.editor.sortName")}
                value={sortNameValue()}
                placeholder={tr("title.editor.sortNamePlaceholder")}
                locked={locks.isLocked("sortName")}
                onToggleLock={() => locks.toggle("sortName")}
                onValueChange={(value) => {
                  setSortNameValue(value)
                  if (value.trim()) locks.autoLock("sortName")
                }}
              />
              <LockedTextInput
                id="meta-original-name"
                label={tr("title.editor.originalName")}
                value={originalName()}
                locked={locks.isLocked("originalName")}
                onToggleLock={() => locks.toggle("originalName")}
                onValueChange={(value) => {
                  setOriginalName(value)
                  locks.autoLock("originalName")
                }}
              />
              <LockedTextInput
                id="meta-tagline"
                label={tr("title.editor.tagline")}
                value={tagline()}
                locked={locks.isLocked("tagline")}
                onToggleLock={() => locks.toggle("tagline")}
                onValueChange={(value) => {
                  setTagline(value)
                  locks.autoLock("tagline")
                }}
              />
            </div>

            <LockedTextarea
              id="meta-overview"
              label={tr("title.editor.overview")}
              rows={4}
              value={overview()}
              locked={locks.isLocked("overview")}
              onToggleLock={() => locks.toggle("overview")}
              onValueChange={(value) => {
                setOverview(value)
                locks.autoLock("overview")
              }}
            />

            <div class="grid gap-4 sm:grid-cols-3">
              <LockedTextInput
                id="meta-year"
                label={tr("title.editor.year")}
                inputmode="numeric"
                value={year()}
                placeholder="2024"
                locked={locks.isLocked("year")}
                onToggleLock={() => locks.toggle("year")}
                onValueChange={(value) => {
                  setYear(value)
                  locks.autoLock("year")
                }}
              />
              <LockedTextInput
                id="meta-release-date"
                label={tr("title.editor.releaseDate")}
                value={releaseDate()}
                placeholder="YYYY-MM-DD"
                locked={locks.isLocked("releaseDate")}
                onToggleLock={() => locks.toggle("releaseDate")}
                onValueChange={(value) => {
                  setReleaseDate(value)
                  locks.autoLock("releaseDate")
                }}
              />
              <LockedTextInput
                id="meta-runtime"
                label={tr("title.editor.runtime")}
                inputmode="numeric"
                value={runtimeMinutes()}
                placeholder="120"
                locked={locks.isLocked("runtimeMinutes")}
                onToggleLock={() => locks.toggle("runtimeMinutes")}
                onValueChange={(value) => {
                  setRuntimeMinutes(value)
                  locks.autoLock("runtimeMinutes")
                }}
              />
              <LockedTextInput
                id="meta-content-rating"
                label={tr("title.editor.contentRating")}
                value={contentRating()}
                placeholder="PG-13"
                locked={locks.isLocked("contentRating")}
                onToggleLock={() => locks.toggle("contentRating")}
                onValueChange={(value) => {
                  setContentRating(value)
                  locks.autoLock("contentRating")
                }}
              />
              <LockedTextInput
                id="meta-rating"
                label={tr("title.editor.rating")}
                inputmode="decimal"
                value={rating()}
                placeholder="0 – 10"
                locked={locks.isLocked("rating")}
                onToggleLock={() => locks.toggle("rating")}
                onValueChange={(value) => {
                  setRating(value)
                  locks.autoLock("rating")
                }}
              />
              <LockedTextInput
                id="meta-language"
                label={tr("title.editor.originalLanguage")}
                value={originalLanguage()}
                placeholder="en"
                locked={locks.isLocked("originalLanguage")}
                onToggleLock={() => locks.toggle("originalLanguage")}
                onValueChange={(value) => {
                  setOriginalLanguage(value)
                  locks.autoLock("originalLanguage")
                }}
              />
            </div>

            <Show when={seed.kind === "show"}>
              <div class="grid gap-4 sm:grid-cols-2">
                <LockedField
                  id="meta-status"
                  label={tr("title.editor.status")}
                  locked={locks.isLocked("status")}
                  onToggleLock={() => locks.toggle("status")}
                >
                  <Select<TitleStatus | "none">
                    items={statusOptions}
                    value={status()}
                    onValueChange={(next) => {
                      if (next !== null) {
                        setStatus(next)
                        locks.autoLock("status")
                      }
                    }}
                  >
                    <SelectTrigger id="meta-status" class="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <For each={statusOptions}>
                        {(option) => (
                          <SelectItem<TitleStatus | "none">
                            value={option.value}
                          >
                            {option.label}
                          </SelectItem>
                        )}
                      </For>
                    </SelectContent>
                  </Select>
                </LockedField>
                <div class="flex flex-col gap-1.5">
                  <label
                    for="meta-episode-order"
                    class="text-muted-foreground text-13px leading-6 font-medium"
                  >
                    {tr("title.editor.episodeOrder")}
                  </label>
                  <Select<EpisodeOrder>
                    items={episodeOrderOptions}
                    value={episodeOrder()}
                    onValueChange={(next) => {
                      if (next !== null) setEpisodeOrder(next)
                    }}
                  >
                    <SelectTrigger id="meta-episode-order" class="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <For each={episodeOrderOptions}>
                        {(option) => (
                          <SelectItem<EpisodeOrder> value={option.value}>
                            {option.label}
                          </SelectItem>
                        )}
                      </For>
                    </SelectContent>
                  </Select>
                  <p class="text-muted-foreground text-xs">
                    {tr("title.editor.episodeOrderHint")}
                  </p>
                </div>
              </div>
            </Show>
          </Show>

          <Show when={tab() === "tags"}>
            <TagChipsEditor
              id="meta-genres"
              label={tr("title.editor.genres")}
              placeholder={tr("title.editor.genresPlaceholder")}
              values={genres()}
              locked={locks.isLocked("genres")}
              onToggleLock={() => locks.toggle("genres")}
              onChange={(next) => {
                setGenres(next)
                locks.autoLock("genres")
              }}
            />

            <TagChipsEditor
              id="meta-studios"
              label={tr("title.editor.studios")}
              placeholder={tr("title.editor.studiosPlaceholder")}
              values={studios()}
              locked={locks.isLocked("studios")}
              onToggleLock={() => locks.toggle("studios")}
              onChange={(next) => {
                setStudios(next)
                locks.autoLock("studios")
              }}
            />

            <TagChipsEditor
              id="meta-tags"
              label={tr("title.editor.tags")}
              placeholder={tr("title.editor.tagsPlaceholder")}
              values={tags()}
              locked={locks.isLocked("tags")}
              onToggleLock={() => locks.toggle("tags")}
              onChange={(next) => {
                setTags(next)
                locks.autoLock("tags")
              }}
            />

            <PairListEditor
              title={tr("title.editor.contentRatingsByCountry")}
              lockLabel={tr("title.editor.contentRating")}
              locked={locks.isLocked("contentRating")}
              onToggleLock={() => locks.toggle("contentRating")}
              entries={contentRatings()}
              keyPlaceholder="DE / US / GB"
              keyAriaLabel={tr("title.editor.ratingCountry")}
              keyClass="text-13px w-24 shrink-0 font-mono uppercase"
              keyMaxLength={2}
              keyTransform={(value) => value.toUpperCase()}
              valuePlaceholder="12 / PG-13 / TV-MA"
              valueAriaLabel={tr("title.editor.ratingValue")}
              addLabel={tr("title.editor.addContentRating")}
              onChangeKey={(id, key) =>
                updatePair(setContentRatings, "contentRating", id, { key })
              }
              onChangeValue={(id, value) =>
                updatePair(setContentRatings, "contentRating", id, { value })
              }
              onRemove={(id) => {
                setContentRatings((prev) =>
                  prev.filter((item) => item.id !== id),
                )
                locks.autoLock("contentRating")
              }}
              onAdd={() => {
                setContentRatings((prev) => [
                  ...prev,
                  { id: rowId(), key: "", value: "" },
                ])
                locks.autoLock("contentRating")
              }}
            />

            <PairListEditor
              title={tr("title.editor.externalIds")}
              lockLabel={tr("title.editor.externalIds")}
              locked={locks.isLocked("externalIds")}
              onToggleLock={() => locks.toggle("externalIds")}
              entries={externalIds()}
              keyPlaceholder="imdb / tmdb / tvdb"
              keyAriaLabel={tr("title.editor.externalIdSite")}
              keyClass="text-13px w-32 shrink-0 font-mono"
              valuePlaceholder="tt0133093"
              valueAriaLabel={tr("title.editor.externalIdValue")}
              valueClass="font-mono"
              addLabel={tr("title.editor.addExternalId")}
              onChangeKey={(id, key) =>
                updatePair(setExternalIds, "externalIds", id, { key })
              }
              onChangeValue={(id, value) =>
                updatePair(setExternalIds, "externalIds", id, { value })
              }
              onRemove={(id) => {
                setExternalIds((prev) => prev.filter((item) => item.id !== id))
                locks.autoLock("externalIds")
              }}
              onAdd={() => {
                setExternalIds((prev) => [
                  ...prev,
                  { id: rowId(), key: "", value: "" },
                ])
                locks.autoLock("externalIds")
              }}
            />

            <div class="flex flex-col gap-2">
              <div class="flex items-center justify-between gap-2">
                <span class="text-muted-foreground text-13px leading-5 font-medium">
                  {tr("title.editor.trailers")}
                </span>
                <FieldLockButton
                  locked={locks.isLocked("trailers")}
                  label={tr("title.editor.trailers")}
                  onToggle={() => locks.toggle("trailers")}
                />
              </div>
              <div class="flex flex-col gap-2">
                <For each={trailers()} keyed={(entry) => entry.id}>
                  {(entry) => (
                    <div class="flex flex-wrap items-center gap-2 sm:flex-nowrap">
                      <Input
                        value={entry().url}
                        placeholder="https://www.youtube.com/watch?v=..."
                        aria-label={tr("title.editor.trailerUrl")}
                        class="text-13px min-w-0 flex-1"
                        onValueChange={(value) => {
                          const targetId = entry().id
                          setTrailers((prev) =>
                            prev.map((item) =>
                              item.id === targetId
                                ? { ...item, url: value }
                                : item,
                            ),
                          )
                          locks.autoLock("trailers")
                        }}
                      />
                      <Input
                        value={entry().name}
                        placeholder={tr("title.editor.trailerName")}
                        aria-label={tr("title.editor.trailerName")}
                        class="text-13px w-36 shrink-0"
                        onValueChange={(value) => {
                          const targetId = entry().id
                          setTrailers((prev) =>
                            prev.map((item) =>
                              item.id === targetId
                                ? { ...item, name: value }
                                : item,
                            ),
                          )
                          locks.autoLock("trailers")
                        }}
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={tr("title.editor.remove")}
                        onClick={() => {
                          const targetId = entry().id
                          setTrailers((prev) =>
                            prev.filter((item) => item.id !== targetId),
                          )
                          locks.autoLock("trailers")
                        }}
                      >
                        <Icon icon={Trash2} />
                      </Button>
                    </div>
                  )}
                </For>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  class="self-start"
                  onClick={() => {
                    setTrailers((prev) => [
                      ...prev,
                      { id: rowId(), url: "", name: "", language: "" },
                    ])
                    locks.autoLock("trailers")
                  }}
                >
                  <Icon icon={Plus} />
                  {tr("title.editor.addTrailer")}
                </Button>
              </div>
            </div>
          </Show>

          <Show when={tab() === "credits"}>
            <div class="flex items-center justify-between gap-2">
              <div>
                <span class="text-sm font-medium">
                  {tr("title.editor.credits")}
                </span>
                <p class="text-muted-foreground text-xs">
                  {tr("title.editor.creditsHint")}
                </p>
              </div>
              <FieldLockButton
                locked={locks.isLocked("credits")}
                label={tr("title.editor.credits")}
                onToggle={() => locks.toggle("credits")}
              />
            </div>

            <div class="flex flex-col gap-2">
              <For each={credits()} keyed={(entry) => entry.id}>
                {(entry, index) => (
                  <div class="flex flex-wrap items-center gap-2 rounded-lg border p-2 sm:flex-nowrap">
                    <div class="w-28 shrink-0">
                      <Select<CreditKind>
                        items={creditKindOptions}
                        value={entry().kind}
                        onValueChange={(next) => {
                          if (next === null) return
                          const targetId = entry().id
                          setCredits((prev) =>
                            prev.map((item) =>
                              item.id === targetId
                                ? { ...item, kind: next }
                                : item,
                            ),
                          )
                          locks.autoLock("credits")
                        }}
                      >
                        <SelectTrigger size="sm" class="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <For each={creditKindOptions}>
                            {(option) => (
                              <SelectItem<CreditKind> value={option.value}>
                                {option.label}
                              </SelectItem>
                            )}
                          </For>
                        </SelectContent>
                      </Select>
                    </div>
                    <Input
                      value={entry().name}
                      placeholder={tr("title.editor.personName")}
                      aria-label={tr("title.editor.personName")}
                      class="text-13px min-w-0 flex-1"
                      onValueChange={(value) => {
                        const targetId = entry().id
                        setCredits((prev) =>
                          prev.map((item) =>
                            item.id === targetId
                              ? { ...item, name: value, tmdbId: null }
                              : item,
                          ),
                        )
                        locks.autoLock("credits")
                      }}
                    />
                    <Input
                      value={entry().role}
                      placeholder={tr("title.editor.personRole")}
                      aria-label={tr("title.editor.personRole")}
                      class="text-13px min-w-0 flex-1"
                      onValueChange={(value) => {
                        const targetId = entry().id
                        setCredits((prev) =>
                          prev.map((item) =>
                            item.id === targetId
                              ? { ...item, role: value }
                              : item,
                          ),
                        )
                        locks.autoLock("credits")
                      }}
                    />
                    <div class="flex shrink-0 items-center gap-0.5">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        disabled={index() === 0}
                        aria-label={tr("title.editor.moveUp")}
                        onClick={() => moveCredit(index(), -1)}
                      >
                        <Icon icon={ArrowUp} class="size-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        disabled={index() === credits().length - 1}
                        aria-label={tr("title.editor.moveDown")}
                        onClick={() => moveCredit(index(), 1)}
                      >
                        <Icon icon={ArrowDown} class="size-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={tr("title.editor.remove")}
                        onClick={() => {
                          const targetId = entry().id
                          setCredits((prev) =>
                            prev.filter((item) => item.id !== targetId),
                          )
                          locks.autoLock("credits")
                        }}
                      >
                        <Icon icon={Trash2} class="size-3.5" />
                      </Button>
                    </div>
                  </div>
                )}
              </For>
              <Button
                type="button"
                variant="outline"
                size="sm"
                class="self-start"
                onClick={() => {
                  setCredits((prev) => [
                    ...prev,
                    {
                      id: rowId(),
                      kind: "actor",
                      name: "",
                      role: "",
                      tmdbId: null,
                    },
                  ])
                  locks.autoLock("credits")
                }}
              >
                <Icon icon={Plus} />
                {tr("title.editor.addCredit")}
              </Button>
            </div>
          </Show>
        </div>
      </div>

      <EditorFooter pending={save.isPending} onClose={props.onClose} />
    </form>
  )
}

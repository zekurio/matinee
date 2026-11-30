import {
  CREDIT_KINDS,
  type CreditKind,
  EPISODE_LOCKABLE_FIELDS,
  EPISODE_ORDERS,
  type EpisodeInfo,
  type EpisodeLockableField,
  EpisodeMetadataUpdate,
  type EpisodeOrder,
  SEASON_LOCKABLE_FIELDS,
  type Season,
  type SeasonLockableField,
  SeasonMetadataUpdate,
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
import type { JSX } from "@solidjs/web"
import { useMutation, useQuery, useQueryClient } from "@tanstack/solid-query"
import { ArrowDown, ArrowUp, Lock, LockOpen, Plus, Trash2, X } from "lucide"
import {
  createMemo,
  createSignal,
  createUniqueId,
  For,
  Match,
  Show,
  Switch,
  untrack,
} from "solid-js"

import { FormAlert } from "@/components/form-alert"
import { invalidateTitleData } from "@/components/identify-dialog"
import { tr, translateKnown } from "@/i18n"
import { Badge } from "@/kit/badge"
import { Button } from "@/kit/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/kit/dialog"
import { Icon } from "@/kit/icon"
import { Input } from "@/kit/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/kit/select"
import { Spinner } from "@/kit/spinner"
import { Switch as Toggle } from "@/kit/switch"
import { Textarea } from "@/kit/textarea"
import { toast } from "@/kit/toast"
import { client, errorMessage, orpc } from "@/lib/rpc"

/** Whose metadata the editor edits: a title, one season, or one episode. */
export type MetadataOwner =
  | { kind: "title" }
  | { kind: "season"; season: number }
  | { kind: "episode"; season: number; episode: number; itemId: string }

type TitleTab = "general" | "tags" | "credits"

type ExternalIdEntry = { id: number; key: string; value: string }
type ContentRatingEntry = { id: number; country: string; rating: string }
type TrailerEntry = { id: number; url: string; name: string; language: string }
type CreditEntry = {
  id: number
  kind: CreditKind
  name: string
  role: string
  tmdbId: string | null
}

/** Parse an optional integer input; empty returns null, invalid returns NaN. */
function parseOptionalInt(raw: string): number | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  if (!/^-?\d+$/.test(trimmed)) return Number.NaN
  return Number(trimmed)
}

/** Parse an optional decimal rating (accepting dot or comma); empty returns null. */
function parseOptionalFloat(raw: string): number | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  const normalized = trimmed.replace(",", ".")
  if (!/^\d+(?:\.\d+)?$/.test(normalized)) return Number.NaN
  return Number(normalized)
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

/** Small lock button beside a field's label. */
function FieldLockButton(props: {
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
function LockedField(props: {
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

/** Chip list editor for genres or studios. */
function TagChipsEditor(props: {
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
function EditorHeader(props: { title: string; description: string }) {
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
function LockAllControl(props: {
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

/**
 * Full metadata editor for a title, season, or episode, backed by
 * `lockedFields` so refreshes respect manual admin edits.
 */
export function MetadataEditorDialog(props: {
  title: Title
  owner: MetadataOwner
  name: string
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const editorKey = createMemo(() => {
    if (!props.open) return ""
    const owner = props.owner
    if (owner.kind === "title") return `title:${props.title.id}`
    if (owner.kind === "season") {
      return `season:${props.title.id}:${owner.season}`
    }
    return `episode:${props.title.id}:${owner.season}:${owner.episode}:${owner.itemId}`
  })

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent
        showCloseButton={false}
        class="flex h-[min(56rem,calc(100dvh-2rem))] flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl"
      >
        <Show when={editorKey()} keyed>
          {(_key) => (
            <Switch>
              <Match when={props.owner.kind === "title"}>
                <TitleMetadataForm
                  title={props.title}
                  name={props.name}
                  onClose={() => props.onOpenChange(false)}
                />
              </Match>
              <Match
                when={props.owner.kind === "season" ? props.owner : undefined}
              >
                {(owner) => (
                  <SeasonMetadataForm
                    title={props.title}
                    seasonNumber={owner().season}
                    name={props.name}
                    onClose={() => props.onOpenChange(false)}
                  />
                )}
              </Match>
              <Match
                when={props.owner.kind === "episode" ? props.owner : undefined}
              >
                {(owner) => (
                  <EpisodeMetadataLoader
                    title={props.title}
                    seasonNumber={owner().season}
                    episodeNumber={owner().episode}
                    itemId={owner().itemId}
                    name={props.name}
                    onClose={() => props.onOpenChange(false)}
                  />
                )}
              </Match>
            </Switch>
          )}
        </Show>
      </DialogContent>
    </Dialog>
  )
}

function TitleMetadataForm(props: {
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
  const [externalIds, setExternalIds] = createSignal<ExternalIdEntry[]>(
    Object.entries(seed.externalIds).map(([key, value]) => ({
      id: rowId(),
      key,
      value,
    })),
  )
  const [contentRatings, setContentRatings] = createSignal<
    ContentRatingEntry[]
  >(
    Object.entries(seed.contentRatings)
      .toSorted(([a], [b]) => a.localeCompare(b))
      .map(([country, ratingValue]) => ({
        id: rowId(),
        country,
        rating: ratingValue,
      })),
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
  const [lockedFields, setLockedFields] = createSignal<TitleLockableField[]>([
    ...seed.lockedFields,
  ])
  const [manuallyUnlocked, setManuallyUnlocked] = createSignal<
    TitleLockableField[]
  >([])

  const isLocked = (field: TitleLockableField) => lockedFields().includes(field)

  const autoLock = (field: TitleLockableField) => {
    if (
      !lockedFields().includes(field) &&
      !manuallyUnlocked().includes(field)
    ) {
      setLockedFields((prev) => [...prev, field])
    }
  }

  const toggleLock = (field: TitleLockableField) => {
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
    TITLE_LOCKABLE_FIELDS.every((field) => lockedFields().includes(field))

  const toggleAll = (lock: boolean) => {
    setLockedFields(lock ? [...TITLE_LOCKABLE_FIELDS] : [])
    setManuallyUnlocked(lock ? [] : [...TITLE_LOCKABLE_FIELDS])
  }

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

    const externalMap: Record<string, string> = {}
    for (const entry of externalIds()) {
      const k = entry.key.trim().toLowerCase()
      const v = entry.value.trim()
      if (k && v) externalMap[k] = v
    }

    const ratingsMap: Record<string, string> = {}
    for (const entry of contentRatings()) {
      const code = entry.country.trim().toUpperCase()
      const val = entry.rating.trim()
      if (code && val) ratingsMap[code] = val
    }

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
      lockedFields: lockedFields(),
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
    autoLock("credits")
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
          allLocked={allLocked()}
          lockedCount={lockedFields().length}
          onToggleAll={toggleAll}
        />
      </div>

      <div class="min-h-0 flex-1 overflow-y-auto px-6 py-5">
        <div class="flex flex-col gap-4">
          <Show when={error()}>
            {(message) => <FormAlert message={message()} />}
          </Show>

          <Show when={tab() === "general"}>
            <div class="grid gap-4 sm:grid-cols-2">
              <LockedField
                id="meta-name"
                label={tr("title.editor.name")}
                locked={isLocked("name")}
                onToggleLock={() => toggleLock("name")}
              >
                <Input
                  id="meta-name"
                  value={name()}
                  onValueChange={(value) => {
                    setName(value)
                    autoLock("name")
                  }}
                />
              </LockedField>
              <LockedField
                id="meta-sort-name"
                label={tr("title.editor.sortName")}
                locked={isLocked("sortName")}
                onToggleLock={() => toggleLock("sortName")}
              >
                <Input
                  id="meta-sort-name"
                  value={sortNameValue()}
                  placeholder={tr("title.editor.sortNamePlaceholder")}
                  onValueChange={(value) => {
                    setSortNameValue(value)
                    if (value.trim()) autoLock("sortName")
                  }}
                />
              </LockedField>
              <LockedField
                id="meta-original-name"
                label={tr("title.editor.originalName")}
                locked={isLocked("originalName")}
                onToggleLock={() => toggleLock("originalName")}
              >
                <Input
                  id="meta-original-name"
                  value={originalName()}
                  onValueChange={(value) => {
                    setOriginalName(value)
                    autoLock("originalName")
                  }}
                />
              </LockedField>
              <LockedField
                id="meta-tagline"
                label={tr("title.editor.tagline")}
                locked={isLocked("tagline")}
                onToggleLock={() => toggleLock("tagline")}
              >
                <Input
                  id="meta-tagline"
                  value={tagline()}
                  onValueChange={(value) => {
                    setTagline(value)
                    autoLock("tagline")
                  }}
                />
              </LockedField>
            </div>

            <LockedField
              id="meta-overview"
              label={tr("title.editor.overview")}
              locked={isLocked("overview")}
              onToggleLock={() => toggleLock("overview")}
            >
              <Textarea
                id="meta-overview"
                rows={4}
                class="max-h-56 overflow-y-auto"
                value={overview()}
                onValueChange={(value) => {
                  setOverview(value)
                  autoLock("overview")
                }}
              />
            </LockedField>

            <div class="grid gap-4 sm:grid-cols-3">
              <LockedField
                id="meta-year"
                label={tr("title.editor.year")}
                locked={isLocked("year")}
                onToggleLock={() => toggleLock("year")}
              >
                <Input
                  id="meta-year"
                  inputmode="numeric"
                  value={year()}
                  placeholder="2024"
                  onValueChange={(value) => {
                    setYear(value)
                    autoLock("year")
                  }}
                />
              </LockedField>
              <LockedField
                id="meta-release-date"
                label={tr("title.editor.releaseDate")}
                locked={isLocked("releaseDate")}
                onToggleLock={() => toggleLock("releaseDate")}
              >
                <Input
                  id="meta-release-date"
                  value={releaseDate()}
                  placeholder="YYYY-MM-DD"
                  onValueChange={(value) => {
                    setReleaseDate(value)
                    autoLock("releaseDate")
                  }}
                />
              </LockedField>
              <LockedField
                id="meta-runtime"
                label={tr("title.editor.runtime")}
                locked={isLocked("runtimeMinutes")}
                onToggleLock={() => toggleLock("runtimeMinutes")}
              >
                <Input
                  id="meta-runtime"
                  inputmode="numeric"
                  value={runtimeMinutes()}
                  placeholder="120"
                  onValueChange={(value) => {
                    setRuntimeMinutes(value)
                    autoLock("runtimeMinutes")
                  }}
                />
              </LockedField>
              <LockedField
                id="meta-content-rating"
                label={tr("title.editor.contentRating")}
                locked={isLocked("contentRating")}
                onToggleLock={() => toggleLock("contentRating")}
              >
                <Input
                  id="meta-content-rating"
                  value={contentRating()}
                  placeholder="PG-13"
                  onValueChange={(value) => {
                    setContentRating(value)
                    autoLock("contentRating")
                  }}
                />
              </LockedField>
              <LockedField
                id="meta-rating"
                label={tr("title.editor.rating")}
                locked={isLocked("rating")}
                onToggleLock={() => toggleLock("rating")}
              >
                <Input
                  id="meta-rating"
                  inputmode="decimal"
                  value={rating()}
                  placeholder="0 – 10"
                  onValueChange={(value) => {
                    setRating(value)
                    autoLock("rating")
                  }}
                />
              </LockedField>
              <LockedField
                id="meta-language"
                label={tr("title.editor.originalLanguage")}
                locked={isLocked("originalLanguage")}
                onToggleLock={() => toggleLock("originalLanguage")}
              >
                <Input
                  id="meta-language"
                  value={originalLanguage()}
                  placeholder="en"
                  onValueChange={(value) => {
                    setOriginalLanguage(value)
                    autoLock("originalLanguage")
                  }}
                />
              </LockedField>
            </div>

            <Show when={seed.kind === "show"}>
              <div class="grid gap-4 sm:grid-cols-2">
                <LockedField
                  id="meta-status"
                  label={tr("title.editor.status")}
                  locked={isLocked("status")}
                  onToggleLock={() => toggleLock("status")}
                >
                  <Select<TitleStatus | "none">
                    items={statusOptions}
                    value={status()}
                    onValueChange={(next) => {
                      if (next !== null) {
                        setStatus(next)
                        autoLock("status")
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
              locked={isLocked("genres")}
              onToggleLock={() => toggleLock("genres")}
              onChange={(next) => {
                setGenres(next)
                autoLock("genres")
              }}
            />

            <TagChipsEditor
              id="meta-studios"
              label={tr("title.editor.studios")}
              placeholder={tr("title.editor.studiosPlaceholder")}
              values={studios()}
              locked={isLocked("studios")}
              onToggleLock={() => toggleLock("studios")}
              onChange={(next) => {
                setStudios(next)
                autoLock("studios")
              }}
            />

            <TagChipsEditor
              id="meta-tags"
              label={tr("title.editor.tags")}
              placeholder={tr("title.editor.tagsPlaceholder")}
              values={tags()}
              locked={isLocked("tags")}
              onToggleLock={() => toggleLock("tags")}
              onChange={(next) => {
                setTags(next)
                autoLock("tags")
              }}
            />

            <div class="flex flex-col gap-2">
              <div class="flex items-center justify-between gap-2">
                <span class="text-muted-foreground text-13px leading-5 font-medium">
                  {tr("title.editor.contentRatingsByCountry")}
                </span>
                <FieldLockButton
                  locked={isLocked("contentRating")}
                  label={tr("title.editor.contentRating")}
                  onToggle={() => toggleLock("contentRating")}
                />
              </div>
              <div class="flex flex-col gap-2">
                <For each={contentRatings()} keyed={(entry) => entry.id}>
                  {(entry) => (
                    <div class="flex items-center gap-2">
                      <Input
                        value={entry().country}
                        placeholder="DE / US / GB"
                        aria-label={tr("title.editor.ratingCountry")}
                        maxlength={2}
                        class="text-13px w-24 shrink-0 font-mono uppercase"
                        onValueChange={(value) => {
                          const targetId = entry().id
                          setContentRatings((prev) =>
                            prev.map((item) =>
                              item.id === targetId
                                ? { ...item, country: value.toUpperCase() }
                                : item,
                            ),
                          )
                          autoLock("contentRating")
                        }}
                      />
                      <Input
                        value={entry().rating}
                        placeholder="12 / PG-13 / TV-MA"
                        aria-label={tr("title.editor.ratingValue")}
                        class="text-13px min-w-0 flex-1"
                        onValueChange={(value) => {
                          const targetId = entry().id
                          setContentRatings((prev) =>
                            prev.map((item) =>
                              item.id === targetId
                                ? { ...item, rating: value }
                                : item,
                            ),
                          )
                          autoLock("contentRating")
                        }}
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={tr("title.editor.remove")}
                        onClick={() => {
                          const targetId = entry().id
                          setContentRatings((prev) =>
                            prev.filter((item) => item.id !== targetId),
                          )
                          autoLock("contentRating")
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
                    setContentRatings((prev) => [
                      ...prev,
                      { id: rowId(), country: "", rating: "" },
                    ])
                    autoLock("contentRating")
                  }}
                >
                  <Icon icon={Plus} />
                  {tr("title.editor.addContentRating")}
                </Button>
              </div>
            </div>

            <div class="flex flex-col gap-2">
              <div class="flex items-center justify-between gap-2">
                <span class="text-muted-foreground text-13px leading-5 font-medium">
                  {tr("title.editor.externalIds")}
                </span>
                <FieldLockButton
                  locked={isLocked("externalIds")}
                  label={tr("title.editor.externalIds")}
                  onToggle={() => toggleLock("externalIds")}
                />
              </div>
              <div class="flex flex-col gap-2">
                <For each={externalIds()} keyed={(entry) => entry.id}>
                  {(entry) => (
                    <div class="flex items-center gap-2">
                      <Input
                        value={entry().key}
                        placeholder="imdb / tmdb / tvdb"
                        aria-label={tr("title.editor.externalIdSite")}
                        class="text-13px w-32 shrink-0 font-mono"
                        onValueChange={(value) => {
                          const targetId = entry().id
                          setExternalIds((prev) =>
                            prev.map((item) =>
                              item.id === targetId
                                ? { ...item, key: value }
                                : item,
                            ),
                          )
                          autoLock("externalIds")
                        }}
                      />
                      <Input
                        value={entry().value}
                        placeholder="tt0133093"
                        aria-label={tr("title.editor.externalIdValue")}
                        class="text-13px min-w-0 flex-1 font-mono"
                        onValueChange={(value) => {
                          const targetId = entry().id
                          setExternalIds((prev) =>
                            prev.map((item) =>
                              item.id === targetId ? { ...item, value } : item,
                            ),
                          )
                          autoLock("externalIds")
                        }}
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={tr("title.editor.remove")}
                        onClick={() => {
                          const targetId = entry().id
                          setExternalIds((prev) =>
                            prev.filter((item) => item.id !== targetId),
                          )
                          autoLock("externalIds")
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
                    setExternalIds((prev) => [
                      ...prev,
                      { id: rowId(), key: "", value: "" },
                    ])
                    autoLock("externalIds")
                  }}
                >
                  <Icon icon={Plus} />
                  {tr("title.editor.addExternalId")}
                </Button>
              </div>
            </div>

            <div class="flex flex-col gap-2">
              <div class="flex items-center justify-between gap-2">
                <span class="text-muted-foreground text-13px leading-5 font-medium">
                  {tr("title.editor.trailers")}
                </span>
                <FieldLockButton
                  locked={isLocked("trailers")}
                  label={tr("title.editor.trailers")}
                  onToggle={() => toggleLock("trailers")}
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
                          autoLock("trailers")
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
                          autoLock("trailers")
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
                          autoLock("trailers")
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
                    autoLock("trailers")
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
                locked={isLocked("credits")}
                label={tr("title.editor.credits")}
                onToggle={() => toggleLock("credits")}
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
                          autoLock("credits")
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
                        autoLock("credits")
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
                        autoLock("credits")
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
                          autoLock("credits")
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
                  autoLock("credits")
                }}
              >
                <Icon icon={Plus} />
                {tr("title.editor.addCredit")}
              </Button>
            </div>
          </Show>
        </div>
      </div>

      <DialogFooter class="mx-0 mb-0 shrink-0 gap-2 border-t px-6 py-4 sm:justify-end">
        <Button
          type="button"
          variant="ghost"
          disabled={save.isPending}
          onClick={() => props.onClose()}
        >
          {tr("common.cancel")}
        </Button>
        <Button type="submit" disabled={save.isPending}>
          <Show when={save.isPending}>
            <Spinner />
          </Show>
          {tr("title.editor.save")}
        </Button>
      </DialogFooter>
    </form>
  )
}

function SeasonMetadataForm(props: {
  title: Title
  seasonNumber: number
  name: string
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const seed = untrack<Season | undefined>(() => {
    const all = [
      ...props.title.seasons,
      ...(props.title.specials ? [props.title.specials] : []),
    ]
    return all.find((entry) => entry.number === props.seasonNumber)
  })

  const [error, setError] = createSignal<string | null>(null)
  const [overview, setOverview] = createSignal(seed?.overview ?? "")
  const [rating, setRating] = createSignal(
    seed?.rating !== null && seed?.rating !== undefined
      ? String(seed.rating)
      : "",
  )
  const [lockedFields, setLockedFields] = createSignal<SeasonLockableField[]>([
    ...(seed?.lockedFields ?? []),
  ])
  const [manuallyUnlocked, setManuallyUnlocked] = createSignal<
    SeasonLockableField[]
  >([])

  const isLocked = (field: SeasonLockableField) =>
    lockedFields().includes(field)

  const autoLock = (field: SeasonLockableField) => {
    if (
      !lockedFields().includes(field) &&
      !manuallyUnlocked().includes(field)
    ) {
      setLockedFields((prev) => [...prev, field])
    }
  }

  const toggleLock = (field: SeasonLockableField) => {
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
    SEASON_LOCKABLE_FIELDS.every((field) => lockedFields().includes(field))

  const toggleAll = (lock: boolean) => {
    setLockedFields(lock ? [...SEASON_LOCKABLE_FIELDS] : [])
    setManuallyUnlocked(lock ? [] : [...SEASON_LOCKABLE_FIELDS])
  }

  const save = useMutation(() => ({
    mutationFn: (payload: SeasonMetadataUpdate) =>
      client.titles.updateSeason(payload),
    onSuccess: async () => {
      await invalidateTitleData(queryClient)
      toast.success(tr("title.editor.saved", { name: props.name }))
      props.onClose()
    },
    onError: (cause: Error) => setError(errorMessage(cause)),
  }))

  const submit = (event: SubmitEvent) => {
    event.preventDefault()
    setError(null)
    const parsedRating = parseOptionalFloat(rating())
    if (parsedRating !== null && Number.isNaN(parsedRating)) {
      setError(
        tr("title.editor.invalidNumber", { field: tr("title.editor.rating") }),
      )
      return
    }
    const checked = SeasonMetadataUpdate.safeParse({
      id: props.title.id,
      season: props.seasonNumber,
      overview: overview().trim() || null,
      rating: parsedRating,
      lockedFields: lockedFields(),
    })
    if (!checked.success) {
      const message = checked.error.issues[0]?.message
      setError(
        message ? translateKnown(message) : tr("title.editor.checkFields"),
      )
      return
    }
    save.mutate(checked.data)
  }

  return (
    <form class="flex min-h-0 flex-1 flex-col" onSubmit={submit}>
      <EditorHeader title={tr("title.editor.title")} description={props.name} />
      <div class="flex shrink-0 items-center justify-end border-b px-6 py-2">
        <LockAllControl
          allLocked={allLocked()}
          lockedCount={lockedFields().length}
          onToggleAll={toggleAll}
        />
      </div>

      <div class="min-h-0 flex-1 overflow-y-auto px-6 py-5">
        <div class="flex flex-col gap-4">
          <Show when={error()}>
            {(message) => <FormAlert message={message()} />}
          </Show>

          <LockedField
            id="season-overview"
            label={tr("title.editor.overview")}
            locked={isLocked("overview")}
            onToggleLock={() => toggleLock("overview")}
          >
            <Textarea
              id="season-overview"
              rows={5}
              class="max-h-56 overflow-y-auto"
              value={overview()}
              onValueChange={(value) => {
                setOverview(value)
                autoLock("overview")
              }}
            />
          </LockedField>

          <LockedField
            id="season-rating"
            label={tr("title.editor.rating")}
            locked={isLocked("rating")}
            onToggleLock={() => toggleLock("rating")}
            class="sm:max-w-xs"
          >
            <Input
              id="season-rating"
              inputmode="decimal"
              value={rating()}
              placeholder="0 – 10"
              onValueChange={(value) => {
                setRating(value)
                autoLock("rating")
              }}
            />
          </LockedField>
        </div>
      </div>

      <DialogFooter class="mx-0 mb-0 shrink-0 gap-2 border-t px-6 py-4 sm:justify-end">
        <Button
          type="button"
          variant="ghost"
          disabled={save.isPending}
          onClick={() => props.onClose()}
        >
          {tr("common.cancel")}
        </Button>
        <Button type="submit" disabled={save.isPending}>
          <Show when={save.isPending}>
            <Spinner />
          </Show>
          {tr("title.editor.save")}
        </Button>
      </DialogFooter>
    </form>
  )
}

function EpisodeMetadataLoader(props: {
  title: Title
  seasonNumber: number
  episodeNumber: number
  itemId: string
  name: string
  onClose: () => void
}) {
  const item = useQuery(() =>
    orpc.media.get.queryOptions({ input: { id: props.itemId } }),
  )
  return (
    <Switch>
      <Match when={item.isPending}>
        <div class="grid flex-1 place-items-center p-6">
          <Spinner class="size-5" />
        </div>
      </Match>
      <Match when={item.isError}>
        <div class="flex flex-1 flex-col gap-4 p-6">
          <DialogHeader>
            <DialogTitle class="text-lg leading-7 font-semibold">
              {tr("title.editor.title")}
            </DialogTitle>
            <DialogDescription>{props.name}</DialogDescription>
          </DialogHeader>
          <FormAlert message={errorMessage(item.error)} />
        </div>
      </Match>
      <Match when={item.isSuccess}>
        <EpisodeMetadataForm
          titleId={props.title.id}
          seasonNumber={props.seasonNumber}
          episodeNumber={props.episodeNumber}
          episode={item.data?.episode ?? null}
          name={props.name}
          onClose={props.onClose}
        />
      </Match>
    </Switch>
  )
}

function EpisodeMetadataForm(props: {
  titleId: string
  seasonNumber: number
  episodeNumber: number
  episode: EpisodeInfo | null
  name: string
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const seed = untrack(() => props.episode)

  const [error, setError] = createSignal<string | null>(null)
  const [episodeName, setEpisodeName] = createSignal(seed?.name ?? "")
  const [overview, setOverview] = createSignal(seed?.overview ?? "")
  const [airDate, setAirDate] = createSignal(seed?.airDate ?? "")
  const [runtimeMinutes, setRuntimeMinutes] = createSignal(
    seed?.runtimeMinutes !== null && seed?.runtimeMinutes !== undefined
      ? String(seed.runtimeMinutes)
      : "",
  )
  const [rating, setRating] = createSignal(
    seed?.rating !== null && seed?.rating !== undefined
      ? String(seed.rating)
      : "",
  )
  const [lockedFields, setLockedFields] = createSignal<EpisodeLockableField[]>([
    ...(seed?.lockedFields ?? []),
  ])
  const [manuallyUnlocked, setManuallyUnlocked] = createSignal<
    EpisodeLockableField[]
  >([])

  const isLocked = (field: EpisodeLockableField) =>
    lockedFields().includes(field)

  const autoLock = (field: EpisodeLockableField) => {
    if (
      !lockedFields().includes(field) &&
      !manuallyUnlocked().includes(field)
    ) {
      setLockedFields((prev) => [...prev, field])
    }
  }

  const toggleLock = (field: EpisodeLockableField) => {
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
    EPISODE_LOCKABLE_FIELDS.every((field) => lockedFields().includes(field))

  const toggleAll = (lock: boolean) => {
    setLockedFields(lock ? [...EPISODE_LOCKABLE_FIELDS] : [])
    setManuallyUnlocked(lock ? [] : [...EPISODE_LOCKABLE_FIELDS])
  }

  const save = useMutation(() => ({
    mutationFn: (payload: EpisodeMetadataUpdate) =>
      client.titles.updateEpisode(payload),
    onSuccess: async () => {
      await invalidateTitleData(queryClient)
      toast.success(tr("title.editor.saved", { name: props.name }))
      props.onClose()
    },
    onError: (cause: Error) => setError(errorMessage(cause)),
  }))

  const submit = (event: SubmitEvent) => {
    event.preventDefault()
    setError(null)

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

    const checked = EpisodeMetadataUpdate.safeParse({
      id: props.titleId,
      season: props.seasonNumber,
      episode: props.episodeNumber,
      name: episodeName().trim() || null,
      overview: overview().trim() || null,
      airDate: airDate().trim() || null,
      runtimeMinutes: parsedRuntime,
      rating: parsedRating,
      lockedFields: lockedFields(),
    })
    if (!checked.success) {
      const message = checked.error.issues[0]?.message
      setError(
        message ? translateKnown(message) : tr("title.editor.checkFields"),
      )
      return
    }
    save.mutate(checked.data)
  }

  return (
    <form class="flex min-h-0 flex-1 flex-col" onSubmit={submit}>
      <EditorHeader title={tr("title.editor.title")} description={props.name} />
      <div class="flex shrink-0 items-center justify-end border-b px-6 py-2">
        <LockAllControl
          allLocked={allLocked()}
          lockedCount={lockedFields().length}
          onToggleAll={toggleAll}
        />
      </div>

      <div class="min-h-0 flex-1 overflow-y-auto px-6 py-5">
        <div class="flex flex-col gap-4">
          <Show when={error()}>
            {(message) => <FormAlert message={message()} />}
          </Show>

          <LockedField
            id="ep-name"
            label={tr("title.editor.name")}
            locked={isLocked("name")}
            onToggleLock={() => toggleLock("name")}
          >
            <Input
              id="ep-name"
              value={episodeName()}
              onValueChange={(value) => {
                setEpisodeName(value)
                autoLock("name")
              }}
            />
          </LockedField>

          <LockedField
            id="ep-overview"
            label={tr("title.editor.overview")}
            locked={isLocked("overview")}
            onToggleLock={() => toggleLock("overview")}
          >
            <Textarea
              id="ep-overview"
              rows={4}
              class="max-h-56 overflow-y-auto"
              value={overview()}
              onValueChange={(value) => {
                setOverview(value)
                autoLock("overview")
              }}
            />
          </LockedField>

          <div class="grid gap-4 sm:grid-cols-3">
            <LockedField
              id="ep-air-date"
              label={tr("title.editor.airDate")}
              locked={isLocked("airDate")}
              onToggleLock={() => toggleLock("airDate")}
            >
              <Input
                id="ep-air-date"
                value={airDate()}
                placeholder="YYYY-MM-DD"
                onValueChange={(value) => {
                  setAirDate(value)
                  autoLock("airDate")
                }}
              />
            </LockedField>
            <LockedField
              id="ep-runtime"
              label={tr("title.editor.runtime")}
              locked={isLocked("runtimeMinutes")}
              onToggleLock={() => toggleLock("runtimeMinutes")}
            >
              <Input
                id="ep-runtime"
                inputmode="numeric"
                value={runtimeMinutes()}
                placeholder="45"
                onValueChange={(value) => {
                  setRuntimeMinutes(value)
                  autoLock("runtimeMinutes")
                }}
              />
            </LockedField>
            <LockedField
              id="ep-rating"
              label={tr("title.editor.rating")}
              locked={isLocked("rating")}
              onToggleLock={() => toggleLock("rating")}
            >
              <Input
                id="ep-rating"
                inputmode="decimal"
                value={rating()}
                placeholder="0 – 10"
                onValueChange={(value) => {
                  setRating(value)
                  autoLock("rating")
                }}
              />
            </LockedField>
          </div>
        </div>
      </div>

      <DialogFooter class="mx-0 mb-0 shrink-0 gap-2 border-t px-6 py-4 sm:justify-end">
        <Button
          type="button"
          variant="ghost"
          disabled={save.isPending}
          onClick={() => props.onClose()}
        >
          {tr("common.cancel")}
        </Button>
        <Button type="submit" disabled={save.isPending}>
          <Show when={save.isPending}>
            <Spinner />
          </Show>
          {tr("title.editor.save")}
        </Button>
      </DialogFooter>
    </form>
  )
}

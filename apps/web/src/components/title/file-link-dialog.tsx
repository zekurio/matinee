import {
  MEDIA_ITEM_ROLES,
  type MediaItem,
  type MediaItemRole,
  MediaLinkUpdate,
  type Title,
  type TitleKind,
  type TitleSummary,
} from "@matinee/contracts"
import { cn } from "@matinee/ui/lib/utils"
import {
  skipToken,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/solid-query"
import { useNavigate } from "@tanstack/solid-router"
import { Check, Lock, Search, Split } from "lucide"
import {
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  For,
  Show,
  untrack,
} from "solid-js"

import { FormAlert } from "@/components/form-alert"
import { invalidateTitleData } from "@/components/identify-dialog"
import { Picture, tone } from "@/components/picture"
import { tr, translateKnown } from "@/i18n"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/kit/alert-dialog"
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
import { toast } from "@/kit/toast"
import { art, present } from "@/lib/media"
import { client, errorMessage, orpc } from "@/lib/rpc"

function parseOptionalInt(raw: string): number | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  if (!/^\d+$/.test(trimmed)) return Number.NaN
  return Number(trimmed)
}

function roleLabel(role: MediaItemRole): string {
  if (role === "main") return tr("title.fileLink.roleMain")
  return tr(`title.extra.${role}`)
}

/**
 * Dialog for `title.update` holders to link a file to a different title, edit
 * season/episode/episode-end/part/role/edition, lock/unlock scanner overrides,
 * or split a file out into its own standalone title.
 */
export function FileLinkDialog(props: {
  item: MediaItem
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent class="flex max-h-[min(44rem,calc(100dvh-2rem))] flex-col gap-0 overflow-hidden p-0 sm:max-w-xl [&_[data-slot=dialog-close]]:top-4 [&_[data-slot=dialog-close]]:right-4">
        <Show when={props.open && props.item.id} keyed>
          {(_id) => (
            <FileLinkForm
              item={props.item}
              onClose={() => props.onOpenChange(false)}
            />
          )}
        </Show>
      </DialogContent>
    </Dialog>
  )
}

type PickedTitle = {
  id: string
  name: string
  year: number | null
  kind: TitleKind
}

function FileLinkForm(props: { item: MediaItem; onClose: () => void }) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const seed = untrack(() => props.item)

  const [error, setError] = createSignal<string | null>(null)
  const [confirmSplit, setConfirmSplit] = createSignal(false)
  const [selectedTitle, setSelectedTitle] = createSignal<PickedTitle | null>(
    seed.title
      ? {
          id: seed.title.id,
          name: seed.title.name,
          year: seed.title.year,
          kind: seed.title.kind,
        }
      : null,
  )
  const [query, setQuery] = createSignal("")
  const [debouncedQuery, setDebouncedQuery] = createSignal("")
  createEffect(
    () => query(),
    (value) => {
      const trimmed = value.trim()
      const timer = setTimeout(() => setDebouncedQuery(trimmed), 200)
      return () => clearTimeout(timer)
    },
  )

  const [role, setRole] = createSignal<MediaItemRole>(seed.role)
  const [seasonNumber, setSeasonNumber] = createSignal(
    seed.seasonNumber !== null ? String(seed.seasonNumber) : "",
  )
  const [episodeNumber, setEpisodeNumber] = createSignal(
    seed.episodeNumber !== null ? String(seed.episodeNumber) : "",
  )
  const [episodeEndNumber, setEpisodeEndNumber] = createSignal(
    seed.episodeEndNumber !== null ? String(seed.episodeEndNumber) : "",
  )
  const [partNumber, setPartNumber] = createSignal(
    seed.partNumber !== null ? String(seed.partNumber) : "",
  )
  const [edition, setEdition] = createSignal(seed.edition ?? "")
  const [linkLocked, setLinkLocked] = createSignal(true)
  const [explicitUnlock, setExplicitUnlock] = createSignal(false)

  const lockOnEdit = () => {
    if (!explicitUnlock()) setLinkLocked(true)
  }

  // Query siblings of the current title to know whether Split is available.
  const currentTitleItems = useQuery(() =>
    orpc.titles.items.queryOptions({
      input: seed.title ? { id: seed.title.id } : skipToken,
    }),
  )
  const canSplit = createMemo(
    () =>
      seed.title !== null &&
      currentTitleItems.isSuccess &&
      currentTitleItems.data.length > 1,
  )

  // Search titles in the same library for picking a target title.
  const titleChoices = useQuery(() =>
    orpc.titles.list.queryOptions({
      input: {
        libraryId: seed.libraryId,
        query: debouncedQuery() || undefined,
        sort: "name",
        limit: 25,
        offset: 0,
      },
    }),
  )
  const candidates = createMemo<TitleSummary[]>(() =>
    titleChoices.isSuccess ? titleChoices.data.items : [],
  )

  const showEpisodesFields = createMemo(
    () => selectedTitle()?.kind === "show" && role() === "main",
  )

  const save = useMutation(() => ({
    mutationFn: (payload: MediaLinkUpdate) => client.media.updateLink(payload),
    onSuccess: async (updated: MediaItem) => {
      await Promise.all([
        invalidateTitleData(queryClient),
        queryClient.invalidateQueries({ queryKey: orpc.libraries.key() }),
      ])
      toast.success(
        updated.linkLocked
          ? tr("title.fileLink.saved")
          : tr("title.fileLink.unlocked"),
      )
      props.onClose()
    },
    onError: (cause: Error) => {
      setError(errorMessage(cause))
    },
  }))

  const split = useMutation(() => ({
    mutationFn: () => client.titles.splitVersion({ id: seed.id }),
    onSuccess: async (created: Title) => {
      await Promise.all([
        invalidateTitleData(queryClient),
        queryClient.invalidateQueries({ queryKey: orpc.libraries.key() }),
      ])
      toast.success(tr("title.fileLink.splitDone", { name: created.name }))
      props.onClose()
      void navigate({
        to: "/titles/$titleId",
        params: { titleId: created.id },
      })
    },
    onError: (cause: Error) => {
      setError(errorMessage(cause))
    },
  }))

  const busy = () => save.isPending || split.isPending

  const submit = (event: SubmitEvent) => {
    event.preventDefault()
    setError(null)

    if (!linkLocked()) {
      save.mutate({ id: seed.id, linkLocked: false })
      return
    }

    const parsedSeason = showEpisodesFields()
      ? parseOptionalInt(seasonNumber())
      : null
    if (parsedSeason !== null && Number.isNaN(parsedSeason)) {
      setError(
        tr("title.editor.invalidNumber", {
          field: tr("title.fileLink.season"),
        }),
      )
      return
    }
    const parsedEpisode = showEpisodesFields()
      ? parseOptionalInt(episodeNumber())
      : null
    if (parsedEpisode !== null && Number.isNaN(parsedEpisode)) {
      setError(
        tr("title.editor.invalidNumber", {
          field: tr("title.fileLink.episode"),
        }),
      )
      return
    }
    const parsedEpisodeEnd = showEpisodesFields()
      ? parseOptionalInt(episodeEndNumber())
      : null
    if (parsedEpisodeEnd !== null && Number.isNaN(parsedEpisodeEnd)) {
      setError(
        tr("title.editor.invalidNumber", {
          field: tr("title.fileLink.episodeEnd"),
        }),
      )
      return
    }
    const parsedPart = parseOptionalInt(partNumber())
    if (parsedPart !== null && Number.isNaN(parsedPart)) {
      setError(
        tr("title.editor.invalidNumber", { field: tr("title.fileLink.part") }),
      )
      return
    }

    const payload = {
      id: seed.id,
      titleId: selectedTitle()?.id,
      seasonNumber: showEpisodesFields() ? parsedSeason : null,
      episodeNumber: showEpisodesFields() ? parsedEpisode : null,
      episodeEndNumber: showEpisodesFields() ? parsedEpisodeEnd : null,
      partNumber: parsedPart,
      role: role(),
      edition: edition().trim() || null,
      linkLocked: true,
    }

    const checked = MediaLinkUpdate.safeParse(payload)
    if (!checked.success) {
      const message = checked.error.issues[0]?.message
      setError(
        message ? translateKnown(message) : tr("title.editor.checkFields"),
      )
      return
    }
    save.mutate(checked.data)
  }

  const roleOptions = MEDIA_ITEM_ROLES.map((value) => ({
    value,
    label: roleLabel(value),
  }))

  const lockSwitchId = createUniqueId()

  return (
    <>
      <form class="flex min-h-0 flex-1 flex-col" onSubmit={submit}>
        <DialogHeader class="shrink-0 border-b px-6 py-4 pr-12">
          <div class="flex items-center gap-2">
            <DialogTitle class="text-lg leading-7 font-semibold">
              {tr("title.fileLink.title")}
            </DialogTitle>
            <Show when={seed.linkLocked}>
              <Badge variant="secondary" class="gap-1">
                <Icon icon={Lock} class="size-3" />
                {tr("title.fileLink.lockedBadge")}
              </Badge>
            </Show>
          </div>
          <DialogDescription class="text-13px mt-0.5 font-mono break-all">
            {seed.relativePath}
          </DialogDescription>
        </DialogHeader>

        <div class="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-6 py-5">
          <Show when={error()}>
            {(message) => <FormAlert message={message()} />}
          </Show>

          <div class="flex flex-col gap-2">
            <div class="flex items-center justify-between gap-2">
              <label
                for="file-link-title-search"
                class="text-muted-foreground text-13px leading-5 font-medium"
              >
                {tr("title.fileLink.targetTitle")}
              </label>
              <Show when={selectedTitle()}>
                {(picked) => (
                  <span class="text-foreground text-13px truncate font-medium">
                    {picked().year
                      ? `${picked().name} (${picked().year})`
                      : picked().name}
                  </span>
                )}
              </Show>
            </div>
            <div class="relative">
              <Icon
                icon={Search}
                class="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2"
              />
              <Input
                id="file-link-title-search"
                type="search"
                value={query()}
                disabled={!linkLocked() || busy()}
                placeholder={tr("title.fileLink.searchTitles")}
                onValueChange={setQuery}
                class="pl-8"
              />
            </div>
            <div class="max-h-40 overflow-y-auto rounded-lg border">
              <Show
                when={!titleChoices.isPending}
                fallback={
                  <div class="grid h-20 place-items-center">
                    <Spinner class="size-4" />
                  </div>
                }
              >
                <Show
                  when={candidates().length > 0}
                  fallback={
                    <p class="text-muted-foreground px-3 py-4 text-center text-sm">
                      {tr("title.fileLink.noTitles")}
                    </p>
                  }
                >
                  <ul class="divide-y">
                    <For each={candidates()} keyed={(entry) => entry.id}>
                      {(entry) => {
                        const active = () => selectedTitle()?.id === entry().id
                        return (
                          <li>
                            <button
                              type="button"
                              disabled={!linkLocked() || busy()}
                              onClick={() => {
                                const current = entry()
                                setSelectedTitle({
                                  id: current.id,
                                  name: current.name,
                                  year: current.year,
                                  kind: current.kind,
                                })
                                lockOnEdit()
                              }}
                              class={cn(
                                "hover:bg-foreground/[0.06] flex w-full items-center gap-2.5 px-2.5 py-2 text-left transition-colors disabled:opacity-50",
                                active() && "bg-primary/10",
                              )}
                            >
                              <span
                                class={cn(
                                  "relative aspect-[2/3] w-7 shrink-0 overflow-hidden rounded border",
                                  tone(entry().id),
                                )}
                              >
                                <Picture
                                  sources={present(art(entry().images.poster))}
                                />
                              </span>
                              <span class="min-w-0 flex-1">
                                <span class="block truncate text-sm font-medium">
                                  {entry().name}
                                </span>
                                <Show when={entry().year}>
                                  <span class="text-muted-foreground block text-xs">
                                    {entry().year}
                                  </span>
                                </Show>
                              </span>
                              <Show when={entry().id === seed.title?.id}>
                                <Badge variant="secondary">
                                  {tr("title.fileLink.current")}
                                </Badge>
                              </Show>
                              <Show when={active()}>
                                <Icon
                                  icon={Check}
                                  class="text-primary size-4 shrink-0"
                                />
                              </Show>
                            </button>
                          </li>
                        )
                      }}
                    </For>
                  </ul>
                </Show>
              </Show>
            </div>
          </div>

          <div class="grid gap-4 sm:grid-cols-2">
            <div class="flex flex-col gap-1.5">
              <label
                for="file-link-role"
                class="text-muted-foreground text-13px leading-5 font-medium"
              >
                {tr("title.fileLink.role")}
              </label>
              <Select<MediaItemRole>
                items={roleOptions}
                value={role()}
                disabled={!linkLocked() || busy()}
                onValueChange={(next) => {
                  if (next !== null) {
                    setRole(next)
                    lockOnEdit()
                  }
                }}
              >
                <SelectTrigger id="file-link-role" class="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <For each={roleOptions}>
                    {(option) => (
                      <SelectItem<MediaItemRole> value={option.value}>
                        {option.label}
                      </SelectItem>
                    )}
                  </For>
                </SelectContent>
              </Select>
            </div>

            <div class="flex flex-col gap-1.5">
              <label
                for="file-link-edition"
                class="text-muted-foreground text-13px leading-5 font-medium"
              >
                {tr("title.fileLink.edition")}
              </label>
              <Input
                id="file-link-edition"
                value={edition()}
                disabled={!linkLocked() || busy()}
                placeholder={tr("title.fileLink.editionPlaceholder")}
                onValueChange={(value) => {
                  setEdition(value)
                  lockOnEdit()
                }}
              />
            </div>
          </div>

          <Show when={showEpisodesFields()}>
            <div class="grid gap-4 sm:grid-cols-3">
              <div class="flex flex-col gap-1.5">
                <label
                  for="file-link-season"
                  class="text-muted-foreground text-13px leading-5 font-medium"
                >
                  {tr("title.fileLink.season")}
                </label>
                <Input
                  id="file-link-season"
                  inputmode="numeric"
                  value={seasonNumber()}
                  disabled={!linkLocked() || busy()}
                  placeholder="1"
                  onValueChange={(value) => {
                    setSeasonNumber(value)
                    lockOnEdit()
                  }}
                />
              </div>
              <div class="flex flex-col gap-1.5">
                <label
                  for="file-link-episode"
                  class="text-muted-foreground text-13px leading-5 font-medium"
                >
                  {tr("title.fileLink.episode")}
                </label>
                <Input
                  id="file-link-episode"
                  inputmode="numeric"
                  value={episodeNumber()}
                  disabled={!linkLocked() || busy()}
                  placeholder="1"
                  onValueChange={(value) => {
                    setEpisodeNumber(value)
                    lockOnEdit()
                  }}
                />
              </div>
              <div class="flex flex-col gap-1.5">
                <label
                  for="file-link-episode-end"
                  class="text-muted-foreground text-13px leading-5 font-medium"
                >
                  {tr("title.fileLink.episodeEnd")}
                </label>
                <Input
                  id="file-link-episode-end"
                  inputmode="numeric"
                  value={episodeEndNumber()}
                  disabled={!linkLocked() || busy()}
                  placeholder={tr("title.fileLink.optional")}
                  onValueChange={(value) => {
                    setEpisodeEndNumber(value)
                    lockOnEdit()
                  }}
                />
              </div>
            </div>
          </Show>

          <div class="grid gap-4 sm:grid-cols-2">
            <div class="flex flex-col gap-1.5">
              <label
                for="file-link-part"
                class="text-muted-foreground text-13px leading-5 font-medium"
              >
                {tr("title.fileLink.part")}
              </label>
              <Input
                id="file-link-part"
                inputmode="numeric"
                value={partNumber()}
                disabled={!linkLocked() || busy()}
                placeholder={tr("title.fileLink.partPlaceholder")}
                onValueChange={(value) => {
                  setPartNumber(value)
                  lockOnEdit()
                }}
              />
            </div>
          </div>

          <div class="flex items-start justify-between gap-4 rounded-lg border px-3.5 py-3">
            <div class="min-w-0 flex-1">
              <label
                for={lockSwitchId}
                class="block cursor-pointer text-sm leading-5 font-medium"
              >
                {tr("title.fileLink.lockLabel")}
              </label>
              <p class="text-muted-foreground text-13px mt-0.5 leading-5">
                {tr("title.fileLink.lockHint")}
              </p>
            </div>
            <Toggle
              id={lockSwitchId}
              checked={linkLocked()}
              disabled={busy()}
              onCheckedChange={(checked) => {
                setLinkLocked(checked)
                setExplicitUnlock(!checked)
              }}
            />
          </div>
        </div>

        <DialogFooter class="mx-0 mb-0 shrink-0 flex-wrap items-center justify-between gap-2 border-t px-6 py-4">
          <div>
            <Show when={canSplit()}>
              <Button
                type="button"
                variant="outline"
                disabled={busy()}
                onClick={() => setConfirmSplit(true)}
              >
                <Icon icon={Split} />
                {tr("title.fileLink.split")}
              </Button>
            </Show>
          </div>
          <div class="flex items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              disabled={busy()}
              onClick={() => props.onClose()}
            >
              {tr("common.cancel")}
            </Button>
            <Button type="submit" disabled={busy()}>
              <Show when={save.isPending}>
                <Spinner class="size-4" />
              </Show>
              {linkLocked()
                ? tr("title.fileLink.save")
                : tr("title.fileLink.unlockAndReassign")}
            </Button>
          </div>
        </DialogFooter>
      </form>

      <AlertDialog
        open={confirmSplit()}
        onOpenChange={(open) => setConfirmSplit(open)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {tr("title.fileLink.splitConfirmTitle")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {tr("title.fileLink.splitConfirmDescription")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => split.mutate()}>
              {tr("title.fileLink.split")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

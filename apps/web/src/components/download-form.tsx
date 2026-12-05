import {
  type DownloadPlan,
  type DownloadSpec,
  type DownloadVideoPreset,
  type DownloadWishes,
  downloadFilePath,
  type MediaItem,
  subtitlePath,
  type SubtitleTrack,
} from "@matinee/contracts"
import { cn } from "@matinee/ui/lib/utils"
import { useMutation, useQuery } from "@tanstack/solid-query"
import { Download } from "lucide"
import { createMemo, createSignal, createUniqueId, For, Show } from "solid-js"

import { formatBitrate } from "@/components/player-format"
import { tr, translateKnown } from "@/i18n"
import { Button } from "@/kit/button"
import {
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/kit/dialog"
import { FieldDescription, FieldLegend, FieldSet } from "@/kit/field"
import { Icon } from "@/kit/icon"
import { Spinner } from "@/kit/spinner"
import { toast } from "@/kit/toast"
import { downloadOriginal, downloadUrl } from "@/lib/download"
import { formatBytes } from "@/lib/format"
import { downloadDevice } from "@/lib/playback-device"
import { client, errorMessage, orpc } from "@/lib/rpc"
import { subtitleLabel, trackDetail } from "@/lib/subtitles"

import { FormAlert } from "./form-alert"

/*
 * The form of `DownloadDialog`: the original file as it is, or one of the
 * server's bitrate presets for this video. Each preset's spec and estimated
 * size come straight from `downloads.resolve`.
 */

const ORIGINAL = "original"

type PresetOption = {
  key: string
  preset: DownloadVideoPreset
  spec: DownloadSpec
  plan: DownloadPlan
}

type ResolvedPresets = {
  baseFileName: string | null
  options: PresetOption[]
  unavailable: string | null
}

function presetKey(preset: DownloadVideoPreset): string {
  return `${preset.height}:${preset.bitrate}`
}

function wishesFor(preset: DownloadVideoPreset | null): DownloadWishes {
  return {
    container: "mp4",
    preset,
    codec: null,
    audio: "preferred",
    audioIndices: [],
    subtitles: "used",
  }
}

/** Resolve every fitting bitrate preset and its estimated size from the server. */
async function resolvePresets(id: string): Promise<ResolvedPresets> {
  const device = downloadDevice()
  const [initial] = await client.downloads.resolve({
    ids: [id],
    device,
    wishes: wishesFor(null),
  })
  if (!initial) {
    return { baseFileName: null, options: [], unavailable: "" }
  }
  if (initial.status === "unavailable") {
    return { baseFileName: null, options: [], unavailable: initial.message }
  }
  const wanted = initial.choices.presets
  if (wanted.length === 0) {
    return {
      baseFileName: initial.baseFileName,
      options: [],
      unavailable: null,
    }
  }
  const initialKey =
    initial.spec.video.mode === "encode"
      ? presetKey({
          height: initial.spec.video.maxHeight,
          bitrate: initial.spec.video.bitrate,
        })
      : null
  const resolved = await Promise.all(
    wanted.map(async (preset): Promise<PresetOption | null> => {
      const key = presetKey(preset)
      if (key === initialKey) {
        return { key, preset, spec: initial.spec, plan: initial.plan }
      }
      const [answer] = await client.downloads.resolve({
        ids: [id],
        device,
        wishes: wishesFor(preset),
      })
      if (!answer || answer.status !== "ready") return null
      return { key, preset, spec: answer.spec, plan: answer.plan }
    }),
  )
  return {
    baseFileName: initial.baseFileName,
    options: resolved.filter((entry): entry is PresetOption => entry !== null),
    unavailable: null,
  }
}

/** The file name a subtitle saves under, like `Movie.en.forced.vtt`. */
function subtitleFileName(
  item: MediaItem,
  track: SubtitleTrack,
  serverBaseName: string | null,
): string {
  const stem =
    serverBaseName ||
    (item.relativePath.split("/").at(-1) ?? item.relativePath).replace(
      /\.[^.]+$/,
      "",
    ) ||
    "video"
  const parts = [stem, track.language ?? "und"]
  if (track.forced) parts.push("forced")
  if (track.sdh) parts.push("sdh")
  return `${parts.join(".")}.${track.delivery === "pgs" ? "sup" : "vtt"}`
}

function presetDescription(plan: DownloadPlan): string {
  return tr(
    plan.video.toneMapped
      ? "downloads.estimateToneMapped"
      : "downloads.estimate",
    { size: formatBytes(plan.estimatedBytes) },
  )
}

export function DownloadForm(props: {
  item: MediaItem
  name: string
  canEncode: boolean
  onDone: () => void
}) {
  const groupName = createUniqueId()
  const [choice, setChoice] = createSignal<string>(ORIGINAL)
  const probed = () => props.item.probe?.video != null
  const offerPresets = () => probed() && props.canEncode

  const presets = useQuery(() => ({
    queryKey: ["downloads", "presets", props.item.id],
    queryFn: () => resolvePresets(props.item.id),
    enabled: offerPresets(),
    retry: false,
  }))
  const subtitles = useQuery(() =>
    orpc.media.subtitles.queryOptions({ input: { id: props.item.id } }),
  )

  const start = useMutation(() => ({
    mutationFn: (spec: DownloadSpec) =>
      client.downloads.start({ id: props.item.id, spec }),
    onSuccess: (download: { id: string; fileName: string }) => {
      downloadUrl(downloadFilePath(download.id), download.fileName)
      toast.success(tr("downloads.started"), {
        description: tr("downloads.started.description"),
      })
      props.onDone()
    },
    onError: (error: Error) => toast.error(errorMessage(error)),
  }))

  const options = () => (presets.isSuccess ? presets.data.options : [])
  const pickedPreset = createMemo(
    () => options().find((entry) => entry.key === choice()) ?? null,
  )
  const selectedBytes = () =>
    choice() === ORIGINAL
      ? props.item.sizeBytes
      : (pickedPreset()?.plan.estimatedBytes ?? null)

  // The original keeps its own streams; only sidecar files next to it need
  // separate links.
  const sidecars = createMemo(() =>
    choice() === ORIGINAL && subtitles.isSuccess
      ? subtitles.data.tracks.filter(
          (track) =>
            (track.delivery === "webvtt" || track.delivery === "pgs") &&
            track.source === "sidecar",
        )
      : [],
  )

  const presetError = () => {
    if (!offerPresets() || presets.isPending) return null
    if (presets.isError) return errorMessage(presets.error)
    if (!presets.isSuccess || presets.data.unavailable === null) return null
    return presets.data.unavailable
      ? translateKnown(presets.data.unavailable)
      : tr("common.error.unknown")
  }

  const submit = () => {
    if (choice() === ORIGINAL) {
      downloadOriginal(props.item)
      props.onDone()
      return
    }
    const picked = pickedPreset()
    if (picked) start.mutate(picked.spec)
  }

  return (
    <form
      class="flex flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
    >
      <DialogHeader>
        <DialogTitle class="text-lg leading-7 font-semibold">
          {tr("downloads.title", { name: props.name })}
        </DialogTitle>
        <DialogDescription class="sr-only">
          {tr("downloads.description")}
        </DialogDescription>
      </DialogHeader>

      <FieldSet class="gap-2.5">
        <FieldLegend variant="label" class="mb-0">
          {tr("downloads.quality")}
        </FieldLegend>
        <div
          role="radiogroup"
          aria-label={tr("downloads.quality")}
          class="flex flex-col gap-2"
        >
          <QualityRow
            name={groupName}
            value={ORIGINAL}
            selected={choice() === ORIGINAL}
            disabled={start.isPending}
            title={tr("downloads.original")}
            description={tr("downloads.original.description", {
              format: props.item.container.toUpperCase(),
              size: formatBytes(props.item.sizeBytes),
            })}
            onSelect={() => setChoice(ORIGINAL)}
          />

          <For each={options()}>
            {(option) => (
              <QualityRow
                name={groupName}
                value={option.key}
                selected={choice() === option.key}
                disabled={start.isPending}
                title={tr("downloads.preset", {
                  resolution: `${option.preset.height}p`,
                  bitrate: formatBitrate(option.preset.bitrate),
                })}
                description={presetDescription(option.plan)}
                onSelect={() => setChoice(option.key)}
              />
            )}
          </For>

          <Show when={offerPresets() && presets.isPending}>
            <div class="text-muted-foreground flex items-center gap-2.5 px-3.5 py-2 text-sm">
              <Spinner class="size-4 opacity-60" />
              <span>{tr("downloads.loadingOptions")}</span>
            </div>
          </Show>
        </div>
      </FieldSet>

      <Show when={presetError()}>
        {(message) => <FormAlert message={message()} />}
      </Show>

      <Show when={sidecars().length > 0}>
        <SubtitleFiles
          item={props.item}
          baseFileName={presets.isSuccess ? presets.data.baseFileName : null}
          files={sidecars()}
          all={subtitles.isSuccess ? subtitles.data.tracks : []}
        />
      </Show>

      <DialogFooter showCancelButton class="-mx-6 -mb-6 px-6 py-4">
        <Button
          type="submit"
          disabled={
            start.isPending ||
            (choice() !== ORIGINAL && pickedPreset() === null)
          }
        >
          <Show when={start.isPending} fallback={<Icon icon={Download} />}>
            <Spinner />
          </Show>
          {(() => {
            const bytes = selectedBytes()
            return bytes !== null
              ? tr("downloads.submitWithSize", { size: formatBytes(bytes) })
              : tr("downloads.submit")
          })()}
        </Button>
      </DialogFooter>
    </form>
  )
}

function QualityRow(props: {
  name: string
  value: string
  selected: boolean
  disabled: boolean
  title: string
  description: string
  onSelect: () => void
}) {
  return (
    <label
      class={cn(
        "flex cursor-pointer items-center gap-3 rounded-lg border px-3.5 py-2.5 text-left transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60",
        props.selected
          ? "border-primary bg-primary/10"
          : "border-foreground/10 hover:border-foreground/25 hover:bg-foreground/[0.04]",
      )}
    >
      <input
        type="radio"
        name={props.name}
        value={props.value}
        checked={props.selected}
        disabled={props.disabled}
        onChange={() => props.onSelect()}
        class="sr-only"
      />
      <span
        aria-hidden="true"
        class={cn(
          "grid size-4 shrink-0 place-items-center rounded-full border",
          props.selected ? "border-primary" : "border-muted-foreground/50",
        )}
      >
        <Show when={props.selected}>
          <span class="bg-primary size-2 rounded-full" />
        </Show>
      </span>
      <span class="min-w-0 flex-1">
        <span class="block text-sm leading-5 font-medium">{props.title}</span>
        <span class="text-muted-foreground text-13px mt-0.5 block leading-5">
          {props.description}
        </span>
      </span>
    </label>
  )
}

/** Links that save subtitle tracks as files next to the video. */
function SubtitleFiles(props: {
  item: MediaItem
  baseFileName: string | null
  files: SubtitleTrack[]
  all: SubtitleTrack[]
}) {
  return (
    <FieldSet>
      <FieldLegend variant="label">{tr("downloads.subtitles")}</FieldLegend>
      <FieldDescription>
        {tr("downloads.subtitles.description")}
      </FieldDescription>
      <ul class="flex flex-col gap-1">
        <For each={props.files}>
          {(track) => {
            const label = () => subtitleLabel(track, props.all)
            return (
              <li>
                <a
                  href={subtitlePath(props.item.id, track.id)}
                  download={subtitleFileName(
                    props.item,
                    track,
                    props.baseFileName,
                  )}
                  aria-label={tr("downloads.subtitles.save", {
                    track: label(),
                  })}
                  class="hover:bg-muted/60 focus-visible:ring-ring flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm outline-none focus-visible:ring-2"
                >
                  <Icon
                    icon={Download}
                    class="text-muted-foreground size-4 shrink-0"
                  />
                  <span class="min-w-0 flex-1 truncate">{label()}</span>
                  <span class="text-muted-foreground shrink-0 text-xs">
                    {trackDetail(track)}
                  </span>
                </a>
              </li>
            )
          }}
        </For>
      </ul>
    </FieldSet>
  )
}

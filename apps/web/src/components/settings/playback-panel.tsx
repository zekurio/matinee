import {
  audioFormatName,
  DEFAULT_NEXT_UP_DAYS,
  type LibraryPreferences,
  ORIGINAL_LANGUAGE,
  PLAYBACK_QUALITY_IDS,
  type PlaybackOptions,
  type PlaybackQuality,
  SKIP_STEPS,
  SUBTITLE_MODES,
  videoCodecName,
} from "@matinee/contracts"
import type { JSX } from "@solidjs/web"
import { useMutation, useQuery, useQueryClient } from "@tanstack/solid-query"
import { For, Show } from "solid-js"

import { formatBitrate } from "@/components/player-format"
import { perLocale, tr } from "@/i18n"
import { toast } from "@/kit/toast"
import { browserAudioCodecs, OPTIONAL_PASSTHROUGH } from "@/lib/audio-support"
import { deviceLanguage, languageName } from "@/lib/languages"
import {
  updatePlaybackPreferences,
  usePlaybackPreferences,
} from "@/lib/playback-sync"
import { client, errorMessage, orpc } from "@/lib/rpc"
import { qualityName } from "@/lib/stats"
import { cueStyle } from "@/lib/subtitle-look"
import { browserVideoCodecs } from "@/lib/video-support"
import {
  type AudioCodecChoice,
  SUBTITLE_BACKGROUNDS,
  SUBTITLE_COLORS,
  SUBTITLE_EDGES,
  SUBTITLE_SCALES,
  usePlayerPreferencesStore,
  type VideoCodecChoice,
} from "@/stores/player-preferences"

import { SelectRow, SwitchRow } from "./setting-controls"
import {
  SettingNote,
  SettingRow,
  SettingRows,
  SettingsSections,
  SettingsSubsection,
} from "./settings-panel"

/** Stands in for null in a select, which only takes strings. */
const UNSET = ""

/**
 * How videos play: the languages, skips, specials, and Next Up, which the
 * account syncs, and
 * the quality, codecs, and the next episode, which stay with this browser.
 * Only what this browser and the server both support is offered.
 */
export function PlaybackPanel() {
  const options = useQuery(() => orpc.playback.options.queryOptions())
  return (
    <SettingsSections>
      <LanguagesSection options={options.data} />
      <SkipsSection />
      <ShowsSection options={options.data} />
      <DeviceSection options={options.data} />
      <SubtitleLookSection />
      <PassthroughSection />
    </SettingsSections>
  )
}

/**
 * The library's languages, after `fixed` choices like the file's default,
 * with `current` too when it isn't among them.
 */
function languageOptions(
  fixed: readonly string[],
  available: readonly string[] | undefined,
  current: string | null,
): string[] {
  const tags = [...(available ?? [])]
  if (current !== null && !fixed.includes(current) && !tags.includes(current)) {
    tags.unshift(current)
  }
  return [...fixed, ...tags]
}

function audioLabel(value: string): string {
  if (value === UNSET) return tr("playback.audio.fileDefault")
  if (value === ORIGINAL_LANGUAGE) return tr("playback.audio.original")
  return languageName(value)
}

function LanguagesSection(props: { options: PlaybackOptions | undefined }) {
  const preferences = usePlaybackPreferences()
  const device = languageName(deviceLanguage())

  return (
    <SettingsSubsection id="languages" title={tr("playback.languages.title")}>
      <SettingRows>
        <SelectRow
          title={tr("playback.audio.title")}
          value={preferences().audioLanguage ?? UNSET}
          options={languageOptions(
            [UNSET, ORIGINAL_LANGUAGE],
            props.options?.audioLanguages,
            preferences().audioLanguage,
          )}
          labelOf={audioLabel}
          onChange={(value) =>
            updatePlaybackPreferences({
              audioLanguage: value === UNSET ? null : value,
            })
          }
        />
        <SelectRow
          title={tr("playback.subtitles.title")}
          value={preferences().subtitleMode}
          options={SUBTITLE_MODES}
          labelOf={(value) => tr(`playback.subtitles.mode.${value}.label`)}
          onChange={(subtitleMode) =>
            updatePlaybackPreferences({ subtitleMode })
          }
        />
        <Show when={preferences().subtitleMode !== "off"}>
          <SelectRow
            title={tr("playback.subtitles.language")}
            value={preferences().subtitleLanguage ?? UNSET}
            options={languageOptions(
              [UNSET],
              props.options?.subtitleLanguages,
              preferences().subtitleLanguage,
            )}
            labelOf={(tag) =>
              tag === UNSET
                ? tr("playback.subtitles.deviceLanguage", { language: device })
                : languageName(tag)
            }
            onChange={(tag) =>
              updatePlaybackPreferences({
                subtitleLanguage: tag === UNSET ? null : tag,
              })
            }
          />
        </Show>
        <SwitchRow
          title={tr("playback.audio.remember")}
          checked={preferences().rememberAudio}
          onChange={(rememberAudio) =>
            updatePlaybackPreferences({ rememberAudio })
          }
        />
        <SwitchRow
          title={tr("playback.subtitles.remember")}
          checked={preferences().rememberSubtitles}
          onChange={(rememberSubtitles) =>
            updatePlaybackPreferences({ rememberSubtitles })
          }
        />
      </SettingRows>
    </SettingsSubsection>
  )
}

/** The skip lengths to offer, with `current` too when it isn't a step. */
function skipOptions(current: number): string[] {
  const steps: number[] = [...SKIP_STEPS]
  if (!steps.includes(current)) steps.push(current)
  return steps.toSorted((a, b) => a - b).map(String)
}

/** How far the skip buttons and keys go each way, which the account syncs. */
function SkipsSection() {
  const preferences = usePlaybackPreferences()
  const labelOf = (value: string) =>
    tr("playback.skip.seconds", { count: Number(value) })
  return (
    <SettingsSubsection id="skips" title={tr("playback.skip.title")}>
      <SettingRows>
        <SelectRow
          title={tr("playback.skip.back")}
          value={String(preferences().skipBackSeconds)}
          options={skipOptions(preferences().skipBackSeconds)}
          labelOf={labelOf}
          onChange={(value) =>
            updatePlaybackPreferences({ skipBackSeconds: Number(value) })
          }
        />
        <SelectRow
          title={tr("playback.skip.forward")}
          value={String(preferences().skipForwardSeconds)}
          options={skipOptions(preferences().skipForwardSeconds)}
          labelOf={labelOf}
          onChange={(value) =>
            updatePlaybackPreferences({ skipForwardSeconds: Number(value) })
          }
        />
      </SettingRows>
    </SettingsSubsection>
  )
}

/**
 * The days in Next Up to offer: the server's choices, with `current` too
 * when it isn't one, in the server's order and no limit last.
 */
function nextUpChoices(
  offered: readonly number[] | undefined,
  current: number,
): string[] {
  const days = [...(offered ?? [current])]
  if (!days.includes(current)) days.push(current)
  const limited = days.filter((day) => day > 0).sort((a, b) => a - b)
  return [...limited, ...(days.includes(0) ? [0] : [])].map(String)
}

/**
 * Whether a show's specials list with its seasons, and how long a show
 * stays in Next Up, which the account syncs and the server applies.
 * Everything listed loads again after a change.
 */
function ShowsSection(props: { options: PlaybackOptions | undefined }) {
  const session = useQuery(() => orpc.auth.session.queryOptions())
  const queryClient = useQueryClient()
  const update = (failed: () => string) =>
    useMutation(() => ({
      mutationFn: (input: Partial<LibraryPreferences>) =>
        client.account.library.setPreferences(input),
      onSuccess: async (saved) => {
        queryClient.setQueryData(orpc.auth.session.queryKey(), { user: saved })
        await queryClient.invalidateQueries()
      },
      onError: (error) =>
        toast.error(failed(), { description: errorMessage(error) }),
    }))
  const specials = update(() => tr("playback.specials.failed"))
  const days = update(() => tr("playback.nextUpDays.failed"))
  const saved = () => session.data?.user?.library
  // The controls move at once; a failure puts them back.
  const checked = () =>
    specials.isPending && specials.variables?.showSpecials !== undefined
      ? specials.variables.showSpecials
      : (saved()?.showSpecials ?? true)
  const nextUpDays = () =>
    days.isPending && days.variables?.nextUpDays !== undefined
      ? days.variables.nextUpDays
      : (saved()?.nextUpDays ?? DEFAULT_NEXT_UP_DAYS)
  return (
    <SettingsSubsection id="shows" title={tr("playback.shows.title")}>
      <SettingRows>
        <SwitchRow
          title={tr("playback.specials.title")}
          checked={checked()}
          onChange={(value) => specials.mutate({ showSpecials: value })}
        />
        <SelectRow
          title={tr("playback.nextUpDays.title")}
          hint={tr("playback.nextUpDays.hint")}
          value={String(nextUpDays())}
          options={nextUpChoices(props.options?.nextUpDays, nextUpDays())}
          labelOf={(value) =>
            value === "0"
              ? tr("playback.nextUpDays.unlimited")
              : tr("playback.nextUpDays.option", { count: Number(value) })
          }
          onChange={(value) => days.mutate({ nextUpDays: Number(value) })}
        />
      </SettingRows>
    </SettingsSubsection>
  )
}

/** A row whose setting has a single possible value here, shown as text. */
function FixedRow(props: {
  title: string
  footer?: JSX.Element
  value: string
}) {
  return (
    <SettingRow title={props.title} layout="split" footer={props.footer}>
      {(ids) => (
        <span
          id={ids.controlId}
          class="text-muted-foreground text-sm @lg:ml-auto"
        >
          {props.value}
        </span>
      )}
    </SettingRow>
  )
}

function DeviceSection(props: { options: PlaybackOptions | undefined }) {
  const device = usePlayerPreferencesStore((state) => state)
  const setDevicePlayback =
    usePlayerPreferencesStore.getState().setDevicePlayback
  // What both ends have, best first. Until the server answers, what this
  // browser plays.
  const videoCodecs = () =>
    browserVideoCodecs().filter(
      (codec) => !props.options || props.options.videoCodecs.includes(codec),
    )
  const audioCodecs = () =>
    browserAudioCodecs().flatMap((codec) =>
      (codec === "opus" || codec === "aac") &&
      (!props.options || props.options.audioCodecs.includes(codec))
        ? [codec]
        : [],
    )
  const autoVideo = () => videoCodecs()[0] ?? "h264"
  const autoAudio = () => audioCodecs()[0] ?? "aac"
  const videoChoices = (): VideoCodecChoice[] => ["auto", ...videoCodecs()]
  const audioChoices = (): AudioCodecChoice[] => ["auto", ...audioCodecs()]
  // The qualities this account may stream. Until the server answers, all.
  const qualities = (): PlaybackQuality[] =>
    props.options
      ? ["original", ...props.options.qualities.map((preset) => preset.id)]
      : [...PLAYBACK_QUALITY_IDS]
  const limitNote = () => {
    const maxBitrate = props.options?.maxBitrate ?? null
    return maxBitrate !== null ? (
      <SettingNote>
        {tr("playback.quality.limit", { rate: formatBitrate(maxBitrate) })}
      </SettingNote>
    ) : undefined
  }

  return (
    <SettingsSubsection id="device" title={tr("playback.device.title")}>
      <SettingRows>
        <Show
          when={qualities().length > 1}
          fallback={
            <FixedRow
              title={tr("playback.quality.title")}
              footer={limitNote()}
              value={qualityName("original")}
            />
          }
        >
          <SelectRow
            title={tr("playback.quality.title")}
            footer={limitNote()}
            value={
              qualities().includes(device().quality)
                ? device().quality
                : "original"
            }
            options={qualities()}
            labelOf={qualityName}
            onChange={(quality) => setDevicePlayback({ quality })}
          />
        </Show>
        <Show
          when={videoCodecs().length > 1}
          fallback={
            <FixedRow title={tr("playback.videoCodec.title")} value="H.264" />
          }
        >
          <SelectRow
            title={tr("playback.videoCodec.title")}
            value={
              videoChoices().includes(device().videoCodec)
                ? device().videoCodec
                : "auto"
            }
            options={videoChoices()}
            labelOf={(codec) =>
              codec === "auto"
                ? tr("playback.codec.automatic", {
                    codec: videoCodecName(autoVideo()),
                  })
                : videoCodecName(codec)
            }
            onChange={(videoCodec) => setDevicePlayback({ videoCodec })}
          />
        </Show>
        <Show
          when={audioCodecs().length > 1}
          fallback={
            <FixedRow title={tr("playback.audioCodec.title")} value="AAC" />
          }
        >
          <SelectRow
            title={tr("playback.audioCodec.title")}
            value={
              audioChoices().includes(device().audioCodec)
                ? device().audioCodec
                : "auto"
            }
            options={audioChoices()}
            labelOf={(codec) =>
              codec === "auto"
                ? tr("playback.codec.automatic", {
                    codec: audioFormatName(autoAudio()),
                  })
                : audioFormatName(codec)
            }
            onChange={(audioCodec) => setDevicePlayback({ audioCodec })}
          />
        </Show>
        <SwitchRow
          title={tr("playback.autoplay.title")}
          checked={device().autoplayNext}
          onChange={(autoplayNext) => setDevicePlayback({ autoplayNext })}
        />
      </SettingRows>
    </SettingsSubsection>
  )
}

const percents = perLocale(
  (locale) => new Intl.NumberFormat(locale, { style: "percent" }),
)

/**
 * How subtitles look in this browser's player, with a line drawn in that
 * look: the phone app's size, color, background, and edge.
 */
function SubtitleLookSection() {
  const device = usePlayerPreferencesStore((state) => state)
  const setDevicePlayback =
    usePlayerPreferencesStore.getState().setDevicePlayback
  const look = () => ({
    scale: device().subtitleScale,
    color: device().subtitleColor,
    background: device().subtitleBackground,
    edge: device().subtitleEdge,
  })
  return (
    <SettingsSubsection
      id="subtitle-look"
      title={tr("playback.subtitleLook.title")}
    >
      <SettingRows>
        <div
          aria-hidden="true"
          class="grid min-h-24 place-items-center rounded-lg bg-[linear-gradient(135deg,#3a4a5c,#1b2430_55%,#5c4a3a)] px-4 py-6 text-center"
          style={cueStyle(look())}
        >
          <span
            class="leading-snug font-medium"
            style={{
              "font-size": "calc(var(--cue-scale) * 1.125rem)",
              color: "var(--cue-color)",
              "background-color": "var(--cue-background)",
              "text-shadow": "var(--cue-shadow)",
            }}
          >
            {tr("playback.subtitleLook.preview")}
          </span>
        </div>
        <SelectRow
          title={tr("playback.subtitleLook.size")}
          footer={<SettingNote>{tr("playback.subtitleLook.note")}</SettingNote>}
          value={String(device().subtitleScale)}
          options={SUBTITLE_SCALES.map(String)}
          labelOf={(value) => percents().format(Number(value))}
          onChange={(value) =>
            setDevicePlayback({ subtitleScale: Number(value) })
          }
        />
        <SelectRow
          title={tr("playback.subtitleLook.color")}
          value={device().subtitleColor}
          options={SUBTITLE_COLORS}
          labelOf={(color) => tr(`playback.subtitleLook.color.${color}`)}
          onChange={(subtitleColor) => setDevicePlayback({ subtitleColor })}
        />
        <SelectRow
          title={tr("playback.subtitleLook.background")}
          value={device().subtitleBackground}
          options={SUBTITLE_BACKGROUNDS}
          labelOf={(background) =>
            tr(`playback.subtitleLook.background.${background}`)
          }
          onChange={(subtitleBackground) =>
            setDevicePlayback({ subtitleBackground })
          }
        />
        <SelectRow
          title={tr("playback.subtitleLook.edge")}
          value={device().subtitleEdge}
          options={SUBTITLE_EDGES}
          labelOf={(edge) => tr(`playback.subtitleLook.edge.${edge}`)}
          onChange={(subtitleEdge) => setDevicePlayback({ subtitleEdge })}
        />
      </SettingRows>
    </SettingsSubsection>
  )
}

/** A switch per format this browser plays that the server could convert. */
function PassthroughSection() {
  const convertAudio = usePlayerPreferencesStore((state) => state.convertAudio)
  const setDevicePlayback =
    usePlayerPreferencesStore.getState().setDevicePlayback
  const codecs = browserAudioCodecs().filter((codec) =>
    OPTIONAL_PASSTHROUGH.includes(codec),
  )

  return (
    <Show when={codecs.length > 0}>
      <SettingsSubsection
        id="passthrough"
        title={tr("playback.passthrough.title")}
      >
        <SettingRows>
          <For each={codecs}>
            {(codec) => (
              <SwitchRow
                title={audioFormatName(codec)}
                checked={!convertAudio().includes(codec)}
                onChange={(on) =>
                  setDevicePlayback({
                    convertAudio: on
                      ? convertAudio().filter((entry) => entry !== codec)
                      : [...convertAudio(), codec],
                  })
                }
              />
            )}
          </For>
        </SettingRows>
      </SettingsSubsection>
    </Show>
  )
}

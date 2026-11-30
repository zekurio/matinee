import {
  type MediaItem,
  PLAYBACK_SPEEDS,
  PlaybackQuality as PlaybackQualitySchema,
} from "@matinee/contracts"
import { AudioLines, Captions, Gauge, Settings } from "lucide"
import { createMemo, Show } from "solid-js"

import { ChapterMenu } from "@/components/chapter-menu"
import {
  audioDetail,
  formatBitrate,
  formatDelay,
} from "@/components/player-format"
import { fileLine } from "@/components/title/file-picker"
import { tr } from "@/i18n"
import { trackLabel } from "@/lib/languages"
import { subtitleLabel, trackDetail } from "@/lib/subtitles"
import {
  selectAudio,
  selectBurnedIn,
  usePlayerStore,
  usePlayerStoreApi,
} from "@/stores/player"

import { controlButtonClass, SUBTITLE_STEP_MS } from "./player-controls"
import {
  type MenuAdjust,
  type MenuChoice,
  type MenuSection,
  type MenuToggle,
  PlayerMenu,
} from "./player-menu"
import type { Playback } from "./use-playback"
import type { Subtitles } from "./use-subtitles"

const OFF = "off"
const SLEEP_MINUTES = [15, 30, 45, 60] as const

/**
 * The chapters, audio, subtitle, and settings menus in the control bar.
 * `split`, as on a touch screen, gives speed and quality a menu each, as the
 * phone app does.
 */
export function PlayerMenus(props: {
  split: boolean
  playback: Playback
  subs: Subtitles
  onSeek: (to: number) => void
  onSpeedChange: (speed: number) => void
  /** The viewer picked an audio track, for the server to remember. */
  onPickAudio: (index: number) => void
  /** Other `role === "main"` versions of this movie or episode, when > 1. */
  versions?: readonly MediaItem[]
  onSelectVersion?: (id: string) => void
  container: () => HTMLElement | undefined
}) {
  const actions = usePlayerStoreApi().getState()
  const speed = usePlayerStore((state) => state.speed)
  const openMenu = usePlayerStore((state) => state.openMenu)
  const delay = usePlayerStore((state) => state.subtitleDelay)
  const burnedIn = usePlayerStore(selectBurnedIn)
  const audio = usePlayerStore(selectAudio)
  const statsOpen = usePlayerStore((state) => state.statsOpen)
  const sleepTimer = usePlayerStore((state) => state.sleepTimer)
  const chapters = usePlayerStore((state) => state.plan.chapters)
  const currentItemId = usePlayerStore((state) => state.itemId)
  const { playback, subs } = props

  // Audio: every track, with the codec and channels its label leaves out.
  const audioSection = createMemo<MenuSection>(() => {
    const current = audio()
    return {
      title: tr("player.menu.audio"),
      value: current === null ? "" : String(current),
      choices: playback.tracks().map((track, position) => ({
        id: String(track.index),
        label: trackLabel(
          track.language,
          track.title,
          tr("player.track.unnamed", { number: position + 1 }),
        ),
        detail: audioDetail(track),
      })),
      onSelect: (id) => {
        if (playback.selectAudio(Number(id))) props.onPickAudio(Number(id))
      },
      empty: tr("player.audio.noTracks"),
    }
  })

  const subtitleSection = createMemo<MenuSection>(() => {
    const tracks = subs.tracks()
    const choices: MenuChoice[] = tracks.map((track) => ({
      id: track.id,
      label: subtitleLabel(track, tracks),
      detail: trackDetail(track),
      disabled: track.delivery === null,
    }))
    return {
      title: tr("player.menu.subtitles"),
      value: subs.selected() ?? OFF,
      // A file without any lists none rather than Off alone.
      choices:
        choices.length === 0
          ? []
          : [{ id: OFF, label: tr("player.subtitles.off") }, ...choices],
      onSelect: (id) => subs.select(id === OFF ? null : id),
      empty: tr("player.subtitles.noTracks"),
    }
  })
  // The shown track's timing. An encode draws a burned-in track where the
  // file says.
  const subtitleTiming = createMemo<MenuAdjust | undefined>(() => {
    if (subs.selected() === null) return undefined
    const ms = delay()
    return {
      title: tr("player.subtitles.delay"),
      value: formatDelay(ms),
      disabledNote: burnedIn() ? tr("player.subtitles.burnedIn") : undefined,
      atStart: ms === 0,
      decrease: {
        label: tr("player.subtitles.earlier"),
        onSelect: () => actions.setSubtitleDelay(ms - SUBTITLE_STEP_MS),
      },
      increase: {
        label: tr("player.subtitles.later"),
        onSelect: () => actions.setSubtitleDelay(ms + SUBTITLE_STEP_MS),
      },
      reset: {
        label: tr("player.subtitles.delayReset"),
        title: tr("player.subtitles.delayResetDetail"),
        onSelect: () => actions.setSubtitleDelay(0),
      },
    }
  })

  // Quality: the file as it is, then the encodes the server offers for it.
  // A file over the account's bit rate limit plays only as an encode.
  const qualitySection = createMemo<MenuSection>(() => {
    const plan = playback.plan()
    const video = plan.item.probe?.video
    const qualities: MenuChoice[] = [
      ...(plan.original
        ? [
            {
              id: "original",
              label: tr("player.quality.original"),
              detail: video?.resolution ?? undefined,
            },
          ]
        : []),
      ...plan.qualities.map((quality) => ({
        id: quality.id,
        label: `${quality.height}p`,
        detail: formatBitrate(quality.bitrate),
      })),
    ]
    return {
      title: tr("player.quality"),
      value: playback.quality(),
      choices: qualities,
      onSelect: (id) => {
        const parsed = PlaybackQualitySchema.safeParse(id)
        if (parsed.success) playback.selectQuality(parsed.data)
      },
    }
  })
  const speedSection = createMemo<MenuSection>(() => ({
    title: tr("player.speed"),
    value: String(speed()),
    choices: PLAYBACK_SPEEDS.map((rate) => ({
      id: String(rate),
      label:
        rate === 1
          ? tr("player.speed.normal")
          : tr("player.speed.rate", { rate }),
    })),
    onSelect: (id) => props.onSpeedChange(Number(id)),
  }))
  const sleepTimerSection = createMemo<MenuSection>(() => {
    const current = sleepTimer()
    const value =
      current.mode === "off"
        ? OFF
        : current.mode === "end"
          ? "end"
          : String(current.minutes)
    return {
      title: tr("player.sleepTimer"),
      value,
      choices: [
        { id: OFF, label: tr("player.sleepTimer.off") },
        ...SLEEP_MINUTES.map((minutes) => ({
          id: String(minutes),
          label: tr("player.sleepTimer.minutes", { minutes }),
        })),
        { id: "end", label: tr("player.sleepTimer.endOfVideo") },
      ],
      onSelect: (id) => {
        if (id === OFF) {
          actions.setSleepTimer({ mode: "off" })
        } else if (id === "end") {
          actions.setSleepTimer({ mode: "end" })
        } else {
          const minutes = Number(id)
          if (minutes > 0) {
            actions.setSleepTimer({
              mode: "minutes",
              minutes,
              endsAt: Date.now() + minutes * 60_000,
            })
          }
        }
      },
    }
  })

  const versionSection = createMemo<MenuSection | null>(() => {
    const list = props.versions ?? []
    if (list.length < 2 || !props.onSelectVersion) return null
    const select = props.onSelectVersion
    return {
      title: tr("player.version"),
      value: currentItemId(),
      choices: list.map((item) => ({
        id: item.id,
        label: item.edition ?? fileLine(item),
        detail: item.edition
          ? [item.probe?.video?.resolution, item.probe?.video?.dynamicRange]
              .filter(Boolean)
              .join(" · ") || undefined
          : undefined,
      })),
      onSelect: (id) => {
        if (id !== currentItemId()) select(id)
      },
    }
  })

  const settingsSections = createMemo(() => {
    const list: MenuSection[] = [
      qualitySection(),
      speedSection(),
      sleepTimerSection(),
    ]
    const versions = versionSection()
    if (versions) list.push(versions)
    return list
  })

  const touchSettingsSections = createMemo(() => {
    const list: MenuSection[] = [qualitySection(), sleepTimerSection()]
    const versions = versionSection()
    if (versions) list.push(versions)
    return list
  })

  const statsToggle = createMemo<MenuToggle>(() => ({
    label: tr("player.stats.toggle"),
    checked: statsOpen(),
    onChange: actions.setStatsOpen,
  }))

  // One menu opens at a time, and the controls stay up while it does.
  const isOpen = (id: string) => openMenu() === id
  const onOpenChange = (id: string) => (open: boolean) =>
    actions.setMenuOpen(id, open)

  return (
    <>
      <ChapterMenu
        chapters={chapters()}
        onSeek={props.onSeek}
        container={props.container}
      />
      <PlayerMenu
        label={tr("player.menu.audio")}
        open={isOpen("audio")}
        onOpenChange={onOpenChange("audio")}
        container={props.container}
        triggerClass={controlButtonClass}
        icon={AudioLines}
        sections={[audioSection()]}
      />
      <PlayerMenu
        label={tr("player.menu.subtitles")}
        open={isOpen("subtitles")}
        onOpenChange={onOpenChange("subtitles")}
        container={props.container}
        triggerClass={controlButtonClass}
        shortcut="c"
        icon={Captions}
        active={subs.selected() !== null}
        sections={[subtitleSection()]}
        adjust={subtitleTiming()}
      />
      <Show
        when={props.split}
        fallback={
          <PlayerMenu
            label={tr("player.menu.settings")}
            open={isOpen("settings")}
            onOpenChange={onOpenChange("settings")}
            container={props.container}
            triggerClass={controlButtonClass}
            icon={Settings}
            sections={settingsSections()}
            toggles={[statsToggle()]}
          />
        }
      >
        <PlayerMenu
          label={tr("player.speed")}
          open={isOpen("speed")}
          onOpenChange={onOpenChange("speed")}
          container={props.container}
          triggerClass={controlButtonClass}
          icon={Gauge}
          sections={[speedSection()]}
        />
        <PlayerMenu
          label={tr("player.quality")}
          open={isOpen("quality")}
          onOpenChange={onOpenChange("quality")}
          container={props.container}
          triggerClass={controlButtonClass}
          icon={Settings}
          sections={touchSettingsSections()}
          toggles={[statsToggle()]}
        />
      </Show>
    </>
  )
}

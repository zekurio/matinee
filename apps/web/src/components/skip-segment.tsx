import type { MediaSegment } from "@matinee/contracts"
import { SkipForward } from "lucide"
import {
  createEffect,
  createMemo,
  createSignal,
  onSettled,
  Show,
} from "solid-js"

import { tr } from "@/i18n"
import { Button } from "@/kit/button"
import { Icon } from "@/kit/icon"
import {
  selectHidden,
  selectNow,
  usePlayerStore,
  usePlayerStoreApi,
} from "@/stores/player"
import { usePlayerPreferencesStore } from "@/stores/player-preferences"

/** How long the button stays up by itself when the controls are hidden. */
const SHOWN_MS = 8000
/** The last second of a segment has nothing left worth skipping. */
const END_S = 1

function skipLabel(kind: MediaSegment["kind"]): string {
  switch (kind) {
    case "intro":
      return tr("player.skip.intro")
    case "recap":
      return tr("player.skip.recap")
    case "credits":
      return tr("player.skip.credits")
    case "preview":
      return tr("player.skip.preview")
  }
}

function skippedFlash(kind: MediaSegment["kind"]): string {
  switch (kind) {
    case "intro":
      return tr("player.flash.skipped.intro")
    case "recap":
      return tr("player.flash.skipped.recap")
    case "credits":
      return tr("player.flash.skipped.credits")
    case "preview":
      return tr("player.flash.skipped.preview")
  }
}

function segmentKey(segment: MediaSegment): string {
  return `${segment.kind}:${segment.start}`
}

/**
 * Skip intro, and the like for the other segments the server found,
 * while the video is in one. Honors per-segment-type skip preferences
 * (`ask`, `autoSkip`, `autoSkipExceptFirst`, `off`). Watch parties always
 * ask rather than skipping everyone unilaterally.
 */
export function SkipSegment(props: {
  segments: readonly MediaSegment[]
  inParty?: boolean
  onSkip: (to: number) => void
}) {
  const { setSkipped, showFlash } = usePlayerStoreApi().getState()
  const now = usePlayerStore(selectNow)
  const playing = usePlayerStore((state) => state.playing)
  const scrubbing = usePlayerStore((state) => state.scrub !== null)
  const skipped = usePlayerStore((state) =>
    state.skipped ? segmentKey(state.skipped) : null,
  )
  const segmentSkip = usePlayerPreferencesStore((state) => state.segmentSkip)

  const active = createMemo(() => {
    const at = now()
    const left = skipped()
    return (
      props.segments.find(
        (entry) =>
          at >= entry.start &&
          at < entry.end - END_S &&
          segmentKey(entry) !== left,
      ) ?? null
    )
  })

  const mode = createMemo(() => {
    const current = active()
    if (!current) return "off"
    if (props.inParty) return "ask"
    return segmentSkip()[current.kind]
  })

  const autoTarget = createMemo(() => {
    const current = active()
    if (!current || !playing() || scrubbing()) return null
    const behavior = mode()
    if (behavior === "autoSkip") return current
    if (behavior === "autoSkipExceptFirst" && !current.firstAppearance) {
      return current
    }
    return null
  })

  createEffect(autoTarget, (target) => {
    if (!target) return
    setSkipped(target)
    props.onSkip(target.end)
    showFlash(SkipForward, skippedFlash(target.kind))
  })

  const prompt = createMemo(() => {
    const current = active()
    if (!current) return null
    const behavior = mode()
    if (behavior === "off" || behavior === "autoSkip") return null
    if (behavior === "autoSkipExceptFirst" && !current.firstAppearance) {
      return null
    }
    return current
  })

  // Keyed, so a new segment shows for a while by itself again.
  return (
    <Show when={prompt()} keyed>
      {(current) => (
        <SkipButton
          segment={current}
          onSkip={() => {
            props.onSkip(current.end)
            setSkipped(current)
          }}
        />
      )}
    </Show>
  )
}

function SkipButton(props: { segment: MediaSegment; onSkip: () => void }) {
  const controlsHidden = usePlayerStore(selectHidden)
  const [fresh, setFresh] = createSignal(true)
  onSettled(() => {
    const timer = window.setTimeout(() => setFresh(false), SHOWN_MS)
    return () => window.clearTimeout(timer)
  })
  return (
    <Show when={fresh() || !controlsHidden()}>
      <Button
        size="lg"
        variant="secondary"
        class="bg-black/80 text-white shadow-lg ring-1 ring-white/15 hover:bg-black/90"
        onClick={() => props.onSkip()}
      >
        {skipLabel(props.segment.kind)}
        <Icon icon={SkipForward} data-icon="inline-end" class="fill-current" />
      </Button>
    </Show>
  )
}

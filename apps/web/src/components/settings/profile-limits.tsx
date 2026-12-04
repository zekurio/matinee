import {
  BITRATE_LIMITS,
  type Library,
  type ParentalPolicy,
  type ProfileLimits,
} from "@matinee/contracts"
import { Show } from "solid-js"

import { tr } from "@/i18n"

import {
  bitrateLabel,
  LibraryPicker,
  limitOf,
  streamLabel,
  streamOptions,
} from "./access-controls"
import {
  bitrateLimitLabel,
  parentalFactLabel,
  streamLimitLabel,
} from "./access-facts"
import { FormSection } from "./form-dialog"
import {
  cloneParentalPolicy,
  emptyParentalPolicy,
  normalizeParentalPolicy,
  ParentalControlsFields,
} from "./parental-controls-fields"
import { SelectRow, SwitchRow } from "./setting-controls"
import { SettingRows } from "./settings-panel"

/*
 * What a profile narrows of its account's access. Each limit either
 * follows the account or is set, and a set one only ever makes it
 * stricter, so the editor offers nothing more generous than following.
 */

/** A limit left out, so the account decides it. */
export const FOLLOW = "account"
type Follow = typeof FOLLOW

type LibraryChoice = Follow | "some"
const LIBRARY_CHOICES: readonly LibraryChoice[] = [FOLLOW, "some"]

type ParentalChoice = Follow | "custom"
const PARENTAL_CHOICES: readonly ParentalChoice[] = [FOLLOW, "custom"]

/** "ask" and "off" only: "add" is never stricter than the account. */
type RequestChoice = Follow | "ask" | "off"
const REQUEST_CHOICES: readonly RequestChoice[] = [FOLLOW, "ask", "off"]

/** The limits as the editor holds them. Limits are text, as selects hold them. */
export type LimitValues = {
  libraries: LibraryChoice
  libraryIds: string[]
  parentalMode: ParentalChoice
  parental: ParentalPolicy
  maxBitrate: string
  maxStreams: string
  transcode: boolean
  downloads: boolean
  requests: RequestChoice
  parties: boolean
}

export function limitValuesOf(limits: ProfileLimits | null): LimitValues {
  const own = limits ?? {}
  const libraries = own.libraries
  const requests = own.requests
  return {
    libraries: libraries && !libraries.all ? "some" : FOLLOW,
    libraryIds: libraries && !libraries.all ? [...libraries.ids] : [],
    parentalMode: own.parental ? "custom" : FOLLOW,
    parental: cloneParentalPolicy(own.parental),
    maxBitrate:
      own.maxBitrate === undefined || own.maxBitrate === null
        ? FOLLOW
        : String(own.maxBitrate),
    maxStreams:
      own.maxStreams === undefined || own.maxStreams === null
        ? FOLLOW
        : String(own.maxStreams),
    transcode: own.transcode !== false,
    downloads: own.downloads !== false,
    requests: requests === "ask" || requests === "off" ? requests : FOLLOW,
    parties: own.parties !== false,
  }
}

/** The limits to save: each one the editor doesn't leave to the account. */
export function limitsOf(value: LimitValues): ProfileLimits | null {
  const parental =
    value.parentalMode === "custom"
      ? normalizeParentalPolicy(value.parental)
      : null
  const limits: ProfileLimits = {
    ...(value.libraries === "some" && {
      libraries: { all: false, ids: value.libraryIds },
    }),
    ...(parental && { parental }),
    ...(value.maxBitrate !== FOLLOW && {
      maxBitrate: limitOf(value.maxBitrate),
    }),
    ...(value.maxStreams !== FOLLOW && {
      maxStreams: limitOf(value.maxStreams),
    }),
    ...(!value.transcode && { transcode: false }),
    ...(!value.downloads && { downloads: false }),
    ...(value.requests !== FOLLOW && { requests: value.requests }),
    ...(!value.parties && { parties: false }),
  }
  return Object.keys(limits).length > 0 ? limits : null
}

/** What a profile's limits hold back, in a line; null when they hold back nothing. */
export function limitsSummary(
  limits: ProfileLimits | null,
  libraries: readonly Library[] | undefined,
): string | null {
  if (!limits) return null
  const parts: string[] = []
  if (limits.libraries && !limits.libraries.all) {
    const names = (libraries ?? [])
      .filter((library) => limits.libraries?.ids.includes(library.id))
      .map((library) => library.name)
    parts.push(
      names.length > 0 && names.length <= 2
        ? names.join(", ")
        : tr("profiles.limits.libraryCount", {
            count: limits.libraries.ids.length,
          }),
    )
  }
  const parental = parentalFactLabel(limits.parental ?? null)
  if (parental) parts.push(parental)
  if (limits.maxBitrate !== undefined && limits.maxBitrate !== null) {
    parts.push(bitrateLimitLabel(limits.maxBitrate))
  }
  if (limits.maxStreams !== undefined && limits.maxStreams !== null) {
    parts.push(streamLimitLabel(limits.maxStreams))
  }
  if (limits.transcode === false) parts.push(tr("access.transcode.off"))
  if (limits.downloads === false) parts.push(tr("access.downloads.off"))
  if (limits.requests === "off") parts.push(tr("access.requests.factOff"))
  if (limits.requests === "ask") parts.push(tr("access.requests.factAsk"))
  if (limits.parties === false) parts.push(tr("profiles.limits.noParties"))
  return parts.length > 0 ? parts.join(" · ") : null
}

/** Bit rate caps from the highest down, after following the account. */
function bitrateChoices(current: string): string[] {
  const values = BITRATE_LIMITS.map(String)
  if (current !== FOLLOW && !values.includes(current)) values.push(current)
  return [FOLLOW, ...values.toSorted((a, b) => Number(b) - Number(a))]
}

/** Stream caps, after following the account; "any number" isn't stricter. */
function streamChoices(current: string): string[] {
  return [FOLLOW, ...streamOptions(current).slice(1)]
}

/** The editor for a profile's limits, as sections of a form dialog. */
export function ProfileLimitsFields(props: {
  value: LimitValues
  libraries: readonly Library[] | undefined
  /** Takes what changed; one call per change, as each replaces the whole. */
  onChange: (patch: Partial<LimitValues>) => void
}) {
  const follow = () => tr("profiles.limits.follow")
  return (
    <>
      <FormSection
        title={tr("access.section.watching")}
        description={tr("profiles.limits.hint")}
      >
        <SettingRows>
          <SelectRow
            title={tr("access.libraries")}
            layout="side"
            options={LIBRARY_CHOICES}
            value={props.value.libraries}
            labelOf={(choice) =>
              choice === FOLLOW ? follow() : tr("access.libraries.picked")
            }
            onChange={(choice) => props.onChange({ libraries: choice })}
            footer={
              <Show when={props.value.libraries === "some"}>
                <LibraryPicker
                  libraries={props.libraries}
                  value={props.value.libraryIds}
                  onChange={(ids) => props.onChange({ libraryIds: ids })}
                />
              </Show>
            }
          />
          <SelectRow
            title={tr("access.bitrate")}
            layout="side"
            options={bitrateChoices(props.value.maxBitrate)}
            value={props.value.maxBitrate}
            labelOf={(value) =>
              value === FOLLOW ? follow() : bitrateLabel(value)
            }
            onChange={(value) => props.onChange({ maxBitrate: value })}
          />
          <SelectRow
            title={tr("access.streams")}
            layout="side"
            options={streamChoices(props.value.maxStreams)}
            value={props.value.maxStreams}
            labelOf={(value) =>
              value === FOLLOW ? follow() : streamLabel(value)
            }
            onChange={(value) => props.onChange({ maxStreams: value })}
          />
          <SwitchRow
            title={tr("access.transcode")}
            hint={tr("profiles.limits.switchHint")}
            checked={props.value.transcode}
            onChange={(checked) => props.onChange({ transcode: checked })}
          />
          <SwitchRow
            title={tr("access.downloads")}
            hint={tr("profiles.limits.switchHint")}
            checked={props.value.downloads}
            onChange={(checked) => props.onChange({ downloads: checked })}
          />
          <SwitchRow
            title={tr("profiles.limits.parties")}
            hint={tr("profiles.limits.switchHint")}
            checked={props.value.parties}
            onChange={(checked) => props.onChange({ parties: checked })}
          />
          <SelectRow
            title={tr("access.requests")}
            layout="side"
            options={REQUEST_CHOICES}
            value={props.value.requests}
            labelOf={(choice) =>
              choice === FOLLOW ? follow() : tr(`access.requests.${choice}`)
            }
            onChange={(choice) => props.onChange({ requests: choice })}
          />
        </SettingRows>
      </FormSection>

      <FormSection
        title={tr("access.section.parental")}
        description={tr("profiles.limits.parentalHint")}
      >
        <SettingRows>
          <SelectRow
            title={tr("access.parental.enable")}
            layout="side"
            options={PARENTAL_CHOICES}
            value={props.value.parentalMode}
            labelOf={(choice) =>
              choice === FOLLOW ? follow() : tr("profiles.limits.parentalOwn")
            }
            onChange={(choice) =>
              props.onChange(
                choice === "custom" && props.value.parentalMode === FOLLOW
                  ? { parentalMode: choice, parental: emptyParentalPolicy() }
                  : { parentalMode: choice },
              )
            }
          />
        </SettingRows>
        <Show when={props.value.parentalMode === "custom"}>
          <ParentalControlsFields
            value={props.value.parental}
            onChange={(next) => props.onChange({ parental: next })}
          />
        </Show>
      </FormSection>
    </>
  )
}

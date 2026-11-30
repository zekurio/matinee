import { PlaybackRules } from "@matinee/contracts"
import { useMutation, useQuery, useQueryClient } from "@tanstack/solid-query"
import { Match, Switch } from "solid-js"

import { tr, translateKnown } from "@/i18n"
import { Skeleton } from "@/kit/skeleton"
import { client, errorMessage, orpc } from "@/lib/rpc"
import { ShownError } from "@/lib/shown-error"

import { InputField } from "./setting-controls"
import { createDraftForm } from "./settings-draft"
import {
  SettingNote,
  SettingRows,
  SettingsSaveBar,
  SettingsSections,
  SettingsSubsection,
} from "./settings-panel"

type Draft = {
  watchedPercent: string
  resumeMinSeconds: string
  playMinSeconds: string
  continueWatchingCutoffDays: string
  nextUpCutoffDays: string
}

function draftFrom(rules: PlaybackRules): Draft {
  return {
    watchedPercent: String(rules.watchedPercent),
    resumeMinSeconds: String(rules.resumeMinSeconds),
    playMinSeconds: String(rules.playMinSeconds),
    continueWatchingCutoffDays:
      rules.continueWatchingCutoffDays === null
        ? ""
        : String(rules.continueWatchingCutoffDays),
    nextUpCutoffDays:
      rules.nextUpCutoffDays === null ? "" : String(rules.nextUpCutoffDays),
  }
}

function parseOptionalInt(text: string): number | null {
  const trimmed = text.trim()
  if (trimmed === "") return null
  return Number(trimmed)
}

export function PlaybackRulesPanel() {
  const rules = useQuery(() => orpc.admin.playbackRules.get.queryOptions())

  return (
    <SettingsSections>
      <Switch>
        <Match when={rules.isPending}>
          <Skeleton class="h-72 rounded-xl" />
        </Match>
        <Match when={rules.isError}>
          <p class="text-muted-foreground text-sm">
            {tr("playbackRules.loadFailed", {
              error: errorMessage(rules.error),
            })}
          </p>
        </Match>
        <Match when={rules.isSuccess && rules.data}>
          {(saved) => <PlaybackRulesForm saved={saved()} />}
        </Match>
      </Switch>
    </SettingsSections>
  )
}

function PlaybackRulesForm(props: { saved: PlaybackRules }) {
  const queryClient = useQueryClient()
  const save = useMutation(() => ({
    mutationFn: (input: PlaybackRules) =>
      client.admin.playbackRules.update(input),
  }))

  const form = createDraftForm<Draft>({
    initial: () => draftFrom(props.saved),
    onSubmit: async (value) => {
      const parsed = PlaybackRules.safeParse({
        watchedPercent: Number(value.watchedPercent.trim()),
        resumeMinSeconds: Number(value.resumeMinSeconds.trim()),
        playMinSeconds: Number(value.playMinSeconds.trim()),
        continueWatchingCutoffDays: parseOptionalInt(
          value.continueWatchingCutoffDays,
        ),
        nextUpCutoffDays: parseOptionalInt(value.nextUpCutoffDays),
      })
      if (!parsed.success) {
        const message = parsed.error.issues.find(
          (issue) => issue.message,
        )?.message
        throw new ShownError(
          message === undefined
            ? tr("playbackRules.checkFields")
            : translateKnown(message),
        )
      }
      const next = await save.mutate(parsed.data)
      queryClient.setQueryData(orpc.admin.playbackRules.get.queryKey(), next)
      await queryClient.invalidateQueries({ queryKey: orpc.home.key() })
      await queryClient.invalidateQueries({ queryKey: orpc.stats.key() })
      form.reset()
    },
  })

  return (
    <form class="contents" onSubmit={(event) => event.preventDefault()}>
      <SettingsSubsection
        id="playback-thresholds"
        title={tr("playbackRules.thresholds.title")}
      >
        <SettingRows>
          <InputField
            form={form}
            name="watchedPercent"
            title={tr("playbackRules.watchedPercent")}
            footer={
              <SettingNote>
                {tr("playbackRules.watchedPercent.note")}
              </SettingNote>
            }
            inputmode="numeric"
            autocomplete="off"
            class="@lg:w-32"
          />
          <InputField
            form={form}
            name="resumeMinSeconds"
            title={tr("playbackRules.resumeMinSeconds")}
            footer={
              <SettingNote>
                {tr("playbackRules.resumeMinSeconds.note")}
              </SettingNote>
            }
            inputmode="numeric"
            autocomplete="off"
            class="@lg:w-32"
          />
          <InputField
            form={form}
            name="playMinSeconds"
            title={tr("playbackRules.playMinSeconds")}
            footer={
              <SettingNote>
                {tr("playbackRules.playMinSeconds.note")}
              </SettingNote>
            }
            inputmode="numeric"
            autocomplete="off"
            class="@lg:w-32"
          />
        </SettingRows>
      </SettingsSubsection>
      <SettingsSubsection
        id="playback-staleness"
        title={tr("playbackRules.staleness.title")}
      >
        <SettingRows>
          <InputField
            form={form}
            name="continueWatchingCutoffDays"
            title={tr("playbackRules.continueWatchingCutoffDays")}
            footer={
              <SettingNote>
                {tr("playbackRules.continueWatchingCutoffDays.note")}
              </SettingNote>
            }
            inputmode="numeric"
            autocomplete="off"
            placeholder={tr("playbackRules.unlimited")}
            class="@lg:w-36"
          />
          <InputField
            form={form}
            name="nextUpCutoffDays"
            title={tr("playbackRules.nextUpCutoffDays")}
            footer={
              <SettingNote>
                {tr("playbackRules.nextUpCutoffDays.note")}
              </SettingNote>
            }
            inputmode="numeric"
            autocomplete="off"
            placeholder={tr("playbackRules.unlimited")}
            class="@lg:w-36"
          />
        </SettingRows>
      </SettingsSubsection>
      <SettingsSaveBar
        dirty={form.dirty()}
        onReset={() => form.reset()}
        onSave={() => form.submit()}
      />
    </form>
  )
}

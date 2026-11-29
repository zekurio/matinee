import { ResumeSettings } from "@matinee/contracts"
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

/** The form. Numbers stay text while typed. */
type Draft = {
  minPercent: string
  maxPercent: string
  minDurationSeconds: string
}

function draftFrom(settings: ResumeSettings): Draft {
  return {
    minPercent: String(settings.minPercent),
    maxPercent: String(settings.maxPercent),
    minDurationSeconds: String(settings.minDurationSeconds),
  }
}

/**
 * When stopping a video leaves a resume point and when it counts as
 * watched, Jellyfin's resume settings, which the server applies to every
 * player's reports.
 */
export function ResumePanel() {
  const settings = useQuery(() => orpc.admin.resume.get.queryOptions())

  return (
    <SettingsSections>
      <Switch>
        <Match when={settings.isPending}>
          <Skeleton class="h-56 rounded-xl" />
        </Match>
        <Match when={settings.isError}>
          <p class="text-muted-foreground text-sm">
            {tr("resume.loadFailed", { error: errorMessage(settings.error) })}
          </p>
        </Match>
        <Match when={settings.isSuccess && settings.data}>
          {(saved) => <ResumeForm saved={saved()} />}
        </Match>
      </Switch>
    </SettingsSections>
  )
}

/**
 * False for the English a schema gives when it names no message of its
 * own, as the server's `mapValidationError` has it: TypeBox's "must be
 * ..." texts, as for an empty field, and the builder's generic ones.
 */
function isUserText(message: string): boolean {
  return (
    message !== "" &&
    !message.startsWith("must ") &&
    message !== "Invalid value" &&
    message !== "Invalid input"
  )
}

function ResumeForm(props: { saved: ResumeSettings }) {
  const queryClient = useQueryClient()
  const save = useMutation(() => ({
    mutationFn: (input: ResumeSettings) => client.admin.resume.update(input),
  }))
  const number = (value: string) =>
    value.trim() === "" ? Number.NaN : Number(value.replace(",", "."))
  // Until the first edit, the form follows the saved settings.
  const form = createDraftForm<Draft>({
    initial: () => draftFrom(props.saved),
    onSubmit: async (value) => {
      const parsed = ResumeSettings.safeParse({
        minPercent: number(value.minPercent),
        maxPercent: number(value.maxPercent),
        minDurationSeconds: number(value.minDurationSeconds),
      })
      if (!parsed.success) {
        const message = parsed.error.issues.find((issue) =>
          isUserText(issue.message),
        )?.message
        throw new ShownError(
          message === undefined
            ? tr("resume.checkFields")
            : translateKnown(message),
        )
      }
      const next = await save.mutate(parsed.data)
      queryClient.setQueryData(orpc.admin.resume.get.queryKey(), next)
      form.reset()
    },
  })

  return (
    <form class="contents" onSubmit={(event) => event.preventDefault()}>
      <SettingsSubsection id="resume" title={tr("resume.title")}>
        <SettingNote>{tr("resume.description")}</SettingNote>
        <SettingRows>
          <InputField
            form={form}
            name="minPercent"
            inputmode="decimal"
            title={tr("resume.minPercent")}
            hint={tr("resume.minPercent.hint")}
          />
          <InputField
            form={form}
            name="maxPercent"
            inputmode="decimal"
            title={tr("resume.maxPercent")}
            hint={tr("resume.maxPercent.hint")}
          />
          <InputField
            form={form}
            name="minDurationSeconds"
            inputmode="numeric"
            title={tr("resume.minDuration")}
            hint={tr("resume.minDuration.hint")}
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

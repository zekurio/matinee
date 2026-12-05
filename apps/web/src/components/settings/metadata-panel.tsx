import type {
  MetadataKeySource,
  MetadataProviderId,
  MetadataSettings,
  MetadataSettingsUpdate,
} from "@matinee/contracts"
import { cn } from "@matinee/ui/lib/utils"
import { useMutation, useQuery, useQueryClient } from "@tanstack/solid-query"
import { PlugZap, Trash2, Undo2 } from "lucide"
import { Match, Show, Switch } from "solid-js"

import { tr, translateKnown } from "@/i18n"
import { Badge } from "@/kit/badge"
import { Button } from "@/kit/button"
import { FeedbackButton } from "@/kit/feedback-button"
import { Icon } from "@/kit/icon"
import { Input } from "@/kit/input"
import { Skeleton } from "@/kit/skeleton"
import { client, errorMessage, orpc } from "@/lib/rpc"
import { ShownError } from "@/lib/shown-error"
import { useActionFeedback } from "@/lib/use-action-feedback"

import { createDraftForm } from "./settings-draft"
import {
  SettingNote,
  SettingRow,
  SettingRows,
  SettingsSaveBar,
  SettingsSections,
  SettingsSubsection,
} from "./settings-panel"

type Draft = {
  tmdbApiKey: string
  clearTmdb: boolean
  tvdbApiKey: string
  clearTvdb: boolean
  tvdbPin: string
  clearTvdbPin: boolean
}

const EMPTY_DRAFT: Draft = {
  tmdbApiKey: "",
  clearTmdb: false,
  tvdbApiKey: "",
  clearTvdb: false,
  tvdbPin: "",
  clearTvdbPin: false,
}

function sourceBadgeVariant(source: MetadataKeySource) {
  return source === "none" ? "outline" : "secondary"
}

function sourceBadgeLabel(source: MetadataKeySource): string {
  switch (source) {
    case "saved":
      return tr("metadata.settings.source.saved")
    case "env":
      return tr("metadata.settings.source.env")
    case "none":
      return tr("metadata.settings.source.none")
  }
}

export function MetadataPanel() {
  const settings = useQuery(() => orpc.metadata.settings.queryOptions())

  return (
    <SettingsSections>
      <Switch>
        <Match when={settings.isPending}>
          <Skeleton class="h-80 rounded-xl" />
        </Match>
        <Match when={settings.isError}>
          <p class="text-muted-foreground text-sm">
            {tr("metadata.settings.loadFailed", {
              error: errorMessage(settings.error),
            })}
          </p>
        </Match>
        <Match when={settings.isSuccess && settings.data}>
          {(saved) => <MetadataForm saved={saved()} />}
        </Match>
      </Switch>
    </SettingsSections>
  )
}

function SecretKeyRow(props: {
  title: string
  value: string
  clearing: boolean
  source: MetadataKeySource
  hasEnv: boolean
  placeholderEmpty: string
  envVarName: string
  onValueChange: (value: string) => void
  onToggleClear: () => void
}) {
  const typed = () => props.value !== ""
  const placeholder = () => {
    const savedHere = props.source === "saved" && !props.clearing
    const fromEnv = props.source === "env" || (props.clearing && props.hasEnv)
    if (savedHere) return tr("metadata.settings.key.saved")
    if (fromEnv) {
      return tr("metadata.settings.key.fromEnv", { env: props.envVarName })
    }
    return props.placeholderEmpty
  }
  const removable = () => props.source === "saved" && !typed()
  const removeLabel = () =>
    props.clearing
      ? tr("metadata.settings.key.keep")
      : props.hasEnv
        ? tr("metadata.settings.key.useEnv")
        : tr("metadata.settings.key.remove")

  return (
    <SettingRow
      title={props.title}
      layout="stack"
      footer={
        <Show when={props.clearing}>
          <SettingNote>
            {props.hasEnv
              ? tr("metadata.settings.key.envApplies", {
                  env: props.envVarName,
                })
              : tr("metadata.settings.key.removed")}
          </SettingNote>
        </Show>
      }
    >
      {(ids) => (
        <div class="relative w-full">
          <Input
            id={ids.controlId}
            type="password"
            autocomplete="new-password"
            spellcheck={false}
            value={props.value}
            placeholder={placeholder()}
            class={cn(removable() && "pr-11")}
            onValueChange={(next) => props.onValueChange(next)}
          />
          <Show when={removable()}>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={removeLabel()}
              title={removeLabel()}
              class={cn(
                "absolute top-1/2 right-1 -translate-y-1/2",
                !props.clearing && "text-destructive hover:text-destructive",
              )}
              onClick={() => props.onToggleClear()}
            >
              <Icon icon={props.clearing ? Undo2 : Trash2} />
            </Button>
          </Show>
        </div>
      )}
    </SettingRow>
  )
}

function MetadataForm(props: { saved: MetadataSettings }) {
  const queryClient = useQueryClient()
  const tmdbTest = useActionFeedback({ successDuration: 2000 })
  const tvdbTest = useActionFeedback({ successDuration: 2000 })

  const save = useMutation(() => ({
    mutationFn: (input: MetadataSettingsUpdate) =>
      client.metadata.updateSettings(input),
  }))

  const form = createDraftForm<Draft>({
    initial: () => ({ ...EMPTY_DRAFT }),
    onSubmit: async (draft) => {
      const tmdbTrim = draft.tmdbApiKey.trim()
      const tvdbTrim = draft.tvdbApiKey.trim()
      const pinTrim = draft.tvdbPin.trim()
      const input: MetadataSettingsUpdate = {
        tmdbApiKey: tmdbTrim ? tmdbTrim : draft.clearTmdb ? null : undefined,
        tvdbApiKey: tvdbTrim ? tvdbTrim : draft.clearTvdb ? null : undefined,
        tvdbPin: pinTrim ? pinTrim : draft.clearTvdbPin ? null : undefined,
      }
      const next = await save.mutate(input)
      queryClient.setQueryData(orpc.metadata.settings.queryKey(), next)
      form.reset()
      tmdbTest.reset()
      tvdbTest.reset()
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: orpc.metadata.key() }),
        queryClient.invalidateQueries({ queryKey: orpc.discover.key() }),
        queryClient.invalidateQueries({ queryKey: orpc.recommendations.key() }),
        queryClient.invalidateQueries({ queryKey: orpc.catalog.key() }),
        queryClient.invalidateQueries({ queryKey: orpc.titles.key() }),
      ])
    },
  })

  const runTest = (provider: MetadataProviderId) => {
    const values = form.values()
    if (provider === "tmdb") {
      const candidate = values.tmdbApiKey.trim()
      void tmdbTest.run(async () => {
        const result = await client.metadata.testProvider({
          provider: "tmdb",
          apiKey: candidate || undefined,
        })
        if (!result.ok) throw new ShownError(translateKnown(result.message))
      })
      return
    }
    const candidateKey = values.tvdbApiKey.trim()
    const candidatePin = values.tvdbPin.trim()
    void tvdbTest.run(async () => {
      const result = await client.metadata.testProvider({
        provider: "tvdb",
        apiKey: candidateKey || undefined,
        pin: candidatePin
          ? candidatePin
          : values.clearTvdbPin
            ? null
            : undefined,
      })
      if (!result.ok) throw new Error(translateKnown(result.message))
    })
  }

  return (
    <form class="contents" onSubmit={(event) => event.preventDefault()}>
      <SettingsSubsection
        id="metadata-tmdb"
        title="TMDB"
        action={
          <div class="flex items-center gap-2">
            <Badge variant={sourceBadgeVariant(props.saved.tmdbSource)}>
              {sourceBadgeLabel(props.saved.tmdbSource)}
            </Badge>
            <FeedbackButton
              type="button"
              variant="outline"
              size="sm"
              state={tmdbTest.feedback().state}
              pendingLabel={tr("metadata.settings.testing")}
              successLabel={tr("metadata.settings.connected")}
              errorLabel={tr("metadata.settings.testFailed")}
              onClick={() => runTest("tmdb")}
            >
              <Icon icon={PlugZap} />
              {tr("metadata.settings.test")}
            </FeedbackButton>
          </div>
        }
      >
        <SettingNote>{tr("metadata.settings.tmdb.note")}</SettingNote>
        <SettingRows>
          <SecretKeyRow
            title={tr("metadata.settings.tmdb.apiKey")}
            value={form.values().tmdbApiKey}
            clearing={form.values().clearTmdb}
            source={props.saved.tmdbSource}
            hasEnv={props.saved.tmdbHasEnv}
            placeholderEmpty={tr("metadata.settings.tmdb.placeholder")}
            envVarName="MATINEE_TMDB_API_KEY"
            onValueChange={(next) => {
              form.set("tmdbApiKey", next)
              if (next) form.set("clearTmdb", false)
              tmdbTest.reset()
            }}
            onToggleClear={() => {
              form.set("clearTmdb", !form.values().clearTmdb)
              tmdbTest.reset()
            }}
          />
        </SettingRows>
      </SettingsSubsection>

      <SettingsSubsection
        id="metadata-tvdb"
        title="TheTVDB"
        action={
          <div class="flex items-center gap-2">
            <Badge variant={sourceBadgeVariant(props.saved.tvdbSource)}>
              {sourceBadgeLabel(props.saved.tvdbSource)}
            </Badge>
            <FeedbackButton
              type="button"
              variant="outline"
              size="sm"
              state={tvdbTest.feedback().state}
              pendingLabel={tr("metadata.settings.testing")}
              successLabel={tr("metadata.settings.connected")}
              errorLabel={tr("metadata.settings.testFailed")}
              onClick={() => runTest("tvdb")}
            >
              <Icon icon={PlugZap} />
              {tr("metadata.settings.test")}
            </FeedbackButton>
          </div>
        }
      >
        <SettingNote>{tr("metadata.settings.tvdb.note")}</SettingNote>
        <SettingRows>
          <SecretKeyRow
            title={tr("metadata.settings.tvdb.apiKey")}
            value={form.values().tvdbApiKey}
            clearing={form.values().clearTvdb}
            source={props.saved.tvdbSource}
            hasEnv={props.saved.tvdbHasEnv}
            placeholderEmpty={tr("metadata.settings.tvdb.placeholder")}
            envVarName="MATINEE_TVDB_API_KEY"
            onValueChange={(next) => {
              form.set("tvdbApiKey", next)
              if (next) form.set("clearTvdb", false)
              tvdbTest.reset()
            }}
            onToggleClear={() => {
              form.set("clearTvdb", !form.values().clearTvdb)
              tvdbTest.reset()
            }}
          />
          <SecretKeyRow
            title={tr("metadata.settings.tvdb.pin")}
            value={form.values().tvdbPin}
            clearing={form.values().clearTvdbPin}
            source={props.saved.tvdbPinSource}
            hasEnv={props.saved.tvdbPinHasEnv}
            placeholderEmpty={tr("metadata.settings.tvdb.pinPlaceholder")}
            envVarName="MATINEE_TVDB_PIN"
            onValueChange={(next) => {
              form.set("tvdbPin", next)
              if (next) form.set("clearTvdbPin", false)
              tvdbTest.reset()
            }}
            onToggleClear={() => {
              form.set("clearTvdbPin", !form.values().clearTvdbPin)
              tvdbTest.reset()
            }}
          />
        </SettingRows>
      </SettingsSubsection>

      <SettingsSaveBar
        dirty={form.dirty()}
        onReset={() => {
          form.reset()
          tmdbTest.reset()
          tvdbTest.reset()
        }}
        onSave={() => form.submit()}
      />
    </form>
  )
}

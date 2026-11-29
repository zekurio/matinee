import type {
  MetadataKeySource,
  MetadataProviderId,
  MetadataProviderTestResult,
  MetadataSettings,
  MetadataSettingsUpdate,
} from "@matinee/contracts"
import { cn } from "@matinee/ui/lib/utils"
import { useMutation, useQuery, useQueryClient } from "@tanstack/solid-query"
import { Check, PlugZap, Trash2, Undo2 } from "lucide"
import { createSignal, Match, Show, Switch } from "solid-js"

import { tr, translateKnown } from "@/i18n"
import { Badge } from "@/kit/badge"
import { Button } from "@/kit/button"
import { Icon } from "@/kit/icon"
import { Input } from "@/kit/input"
import { Skeleton } from "@/kit/skeleton"
import { Spinner } from "@/kit/spinner"
import { client, errorMessage, orpc } from "@/lib/rpc"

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

function TestFeedback(props: { result: MetadataProviderTestResult | null }) {
  return (
    <Show when={props.result}>
      {(result) => (
        <p
          role="status"
          class={cn(
            "text-13px flex items-center gap-1.5",
            result().ok
              ? "text-emerald-600 dark:text-emerald-400"
              : "text-destructive",
          )}
        >
          <Show when={result().ok}>
            <Icon icon={Check} class="size-3.5 shrink-0" />
          </Show>
          <span>{translateKnown(result().message)}</span>
        </p>
      )}
    </Show>
  )
}

function MetadataForm(props: { saved: MetadataSettings }) {
  const queryClient = useQueryClient()
  const [tmdbTest, setTmdbTest] =
    createSignal<MetadataProviderTestResult | null>(null)
  const [tvdbTest, setTvdbTest] =
    createSignal<MetadataProviderTestResult | null>(null)

  const save = useMutation(() => ({
    mutationFn: (input: MetadataSettingsUpdate) =>
      client.metadata.updateSettings(input),
  }))

  const testProvider = useMutation(() => ({
    mutationFn: (input: {
      provider: MetadataProviderId
      apiKey?: string
      pin?: string | null
    }) => client.metadata.testProvider(input),
    onSuccess: (result, variables) => {
      if (variables.provider === "tmdb") setTmdbTest(result)
      else setTvdbTest(result)
    },
    onError: (error: Error, variables) => {
      const failure: MetadataProviderTestResult = {
        ok: false,
        message: errorMessage(error),
      }
      if (variables.provider === "tmdb") setTmdbTest(failure)
      else setTvdbTest(failure)
    },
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
      setTmdbTest(null)
      setTvdbTest(null)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: orpc.metadata.key() }),
        queryClient.invalidateQueries({ queryKey: orpc.discover.key() }),
        queryClient.invalidateQueries({ queryKey: orpc.recommendations.key() }),
        queryClient.invalidateQueries({ queryKey: orpc.catalog.key() }),
        queryClient.invalidateQueries({ queryKey: orpc.titles.key() }),
      ])
    },
  })

  const testingTmdb = () =>
    testProvider.isPending && testProvider.variables?.provider === "tmdb"
  const testingTvdb = () =>
    testProvider.isPending && testProvider.variables?.provider === "tvdb"

  const runTest = (provider: MetadataProviderId) => {
    const values = form.values()
    if (provider === "tmdb") {
      setTmdbTest(null)
      const candidate = values.tmdbApiKey.trim()
      testProvider.mutate({
        provider: "tmdb",
        apiKey: candidate || undefined,
      })
      return
    }
    setTvdbTest(null)
    const candidateKey = values.tvdbApiKey.trim()
    const candidatePin = values.tvdbPin.trim()
    testProvider.mutate({
      provider: "tvdb",
      apiKey: candidateKey || undefined,
      pin: candidatePin ? candidatePin : values.clearTvdbPin ? null : undefined,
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
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={testingTmdb()}
              onClick={() => runTest("tmdb")}
            >
              <Show when={testingTmdb()} fallback={<Icon icon={PlugZap} />}>
                <Spinner class="size-3.5" />
              </Show>
              {tr("metadata.settings.test")}
            </Button>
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
              setTmdbTest(null)
            }}
            onToggleClear={() => {
              form.set("clearTmdb", !form.values().clearTmdb)
              setTmdbTest(null)
            }}
          />
        </SettingRows>
        <TestFeedback result={tmdbTest()} />
      </SettingsSubsection>

      <SettingsSubsection
        id="metadata-tvdb"
        title="TheTVDB"
        action={
          <div class="flex items-center gap-2">
            <Badge variant={sourceBadgeVariant(props.saved.tvdbSource)}>
              {sourceBadgeLabel(props.saved.tvdbSource)}
            </Badge>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={testingTvdb()}
              onClick={() => runTest("tvdb")}
            >
              <Show when={testingTvdb()} fallback={<Icon icon={PlugZap} />}>
                <Spinner class="size-3.5" />
              </Show>
              {tr("metadata.settings.test")}
            </Button>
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
              setTvdbTest(null)
            }}
            onToggleClear={() => {
              form.set("clearTvdb", !form.values().clearTvdb)
              setTvdbTest(null)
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
              setTvdbTest(null)
            }}
            onToggleClear={() => {
              form.set("clearTvdbPin", !form.values().clearTvdbPin)
              setTvdbTest(null)
            }}
          />
        </SettingRows>
        <TestFeedback result={tvdbTest()} />
      </SettingsSubsection>

      <SettingsSaveBar
        dirty={form.dirty()}
        onReset={() => {
          form.reset()
          setTmdbTest(null)
          setTvdbTest(null)
        }}
        onSave={() => form.submit()}
      />
    </form>
  )
}

import {
  WEBHOOK_EVENTS,
  WEBHOOK_FORMATS,
  type WebhookEvent,
  type WebhookFormat,
  type WebhookTarget,
  type WebhookTargetInput,
  WebhookTargetInput as WebhookTargetInputSchema,
  type WebhookTargetUpdateInput,
} from "@matinee/contracts"
import { cn } from "@matinee/ui/lib/utils"
import { useMutation, useQuery, useQueryClient } from "@tanstack/solid-query"
import { Pencil, Plus, Send, Trash2, Undo2, Webhook } from "lucide"
import { createSignal, For, Show } from "solid-js"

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
import { Checkbox } from "@/kit/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/kit/dialog"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/kit/empty"
import { Icon } from "@/kit/icon"
import { Input } from "@/kit/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/kit/select"
import { Skeleton } from "@/kit/skeleton"
import { Switch } from "@/kit/switch"
import { toast } from "@/kit/toast"
import { createForm } from "@/lib/form"
import { client, errorMessage, orpc } from "@/lib/rpc"

import {
  RowIcon,
  SettingNote,
  SettingRow,
  SettingRows,
  SettingsSections,
  SettingsSubsection,
} from "./settings-panel"

type WebhookDraft = {
  name: string
  url: string
  format: WebhookFormat
  events: WebhookEvent[]
  secret: string
  clearSecret: boolean
  enabled: boolean
}

function emptyDraft(): WebhookDraft {
  return {
    name: "",
    url: "",
    format: "json",
    events: ["stream.started", "media.added", "request.created"],
    secret: "",
    clearSecret: false,
    enabled: true,
  }
}

function draftFromTarget(target: WebhookTarget): WebhookDraft {
  return {
    name: target.name,
    url: target.url,
    format: target.format,
    events: [...target.events],
    secret: "",
    clearSecret: false,
    enabled: target.enabled,
  }
}

/** Outbound webhook management under Settings → Webhooks. */
export function WebhooksPanel() {
  const queryClient = useQueryClient()
  const list = useQuery(() => orpc.admin.webhooks.list.queryOptions())
  const [editing, setEditing] = createSignal<WebhookTarget | "new" | null>(null)
  const [removing, setRemoving] = createSignal<WebhookTarget | null>(null)
  const [testingId, setTestingId] = createSignal<string | null>(null)

  const invalidate = () =>
    queryClient.invalidateQueries({
      queryKey: orpc.admin.webhooks.list.queryKey(),
    })

  const toggle = useMutation(() => ({
    mutationFn: (target: WebhookTarget) =>
      client.admin.webhooks.update({
        id: target.id,
        name: target.name,
        url: target.url,
        format: target.format,
        events: target.events,
        enabled: !target.enabled,
      }),
    onSuccess: () => void invalidate(),
    onError: (cause) =>
      toast.error(tr("webhooks.toggleFailed"), {
        description: errorMessage(cause),
      }),
  }))

  const remove = useMutation(() => ({
    mutationFn: (id: string) => client.admin.webhooks.remove({ id }),
    onSuccess: () => {
      setRemoving(null)
      toast.success(tr("webhooks.deleted"))
      void invalidate()
    },
    onError: (cause) =>
      toast.error(tr("webhooks.deleteFailed"), {
        description: errorMessage(cause),
      }),
  }))

  const sendTest = async (target: WebhookTarget) => {
    setTestingId(target.id)
    try {
      const result = await client.admin.webhooks.test({ id: target.id })
      if (result.ok) {
        toast.success(tr("webhooks.testSuccess"), {
          description: result.message,
        })
      } else {
        toast.error(tr("webhooks.testFailed"), {
          description: result.message,
        })
      }
    } catch (cause) {
      toast.error(tr("webhooks.testFailed"), {
        description: errorMessage(cause),
      })
    } finally {
      setTestingId(null)
    }
  }

  return (
    <SettingsSections>
      <SettingsSubsection
        id="webhooks"
        title={tr("webhooks.title")}
        action={
          <Button type="button" onClick={() => setEditing("new")}>
            <Icon icon={Plus} />
            {tr("webhooks.add")}
          </Button>
        }
      >
        <Show
          when={list.isSuccess ? list.data : undefined}
          fallback={
            <Show
              when={list.isError}
              fallback={<Skeleton class="h-44 rounded-xl" />}
            >
              <div class="flex flex-col items-start gap-3 rounded-xl border p-4">
                <p class="text-muted-foreground text-sm">
                  {tr("webhooks.loadFailed", {
                    error: errorMessage(list.error),
                  })}
                </p>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void list.refetch()}
                >
                  {tr("webhooks.retry")}
                </Button>
              </div>
            </Show>
          }
        >
          {(targets) => (
            <Show
              when={targets().length > 0}
              fallback={
                <Empty class="rounded-xl border">
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <Icon icon={Webhook} />
                    </EmptyMedia>
                    <EmptyTitle>{tr("webhooks.empty")}</EmptyTitle>
                    <EmptyDescription>
                      {tr("webhooks.emptyHint")}
                    </EmptyDescription>
                  </EmptyHeader>
                  <Button type="button" onClick={() => setEditing("new")}>
                    <Icon icon={Plus} />
                    {tr("webhooks.add")}
                  </Button>
                </Empty>
              }
            >
              <SettingRows>
                <For each={targets()} keyed={(target) => target.id}>
                  {(target) => {
                    const testing = () => testingId() === target().id
                    return (
                      <div class="flex flex-col gap-3 px-4 py-3">
                        <div class="flex flex-wrap items-start justify-between gap-3">
                          <div class="flex min-w-0 flex-1 items-start gap-3">
                            <RowIcon>
                              <Icon icon={Webhook} />
                            </RowIcon>
                            <div class="min-w-0 flex-1">
                              <div class="flex flex-wrap items-center gap-2">
                                <p class="truncate text-sm font-medium">
                                  {target().name}
                                </p>
                                <Badge variant="secondary">
                                  {tr(`webhooks.format.${target().format}`)}
                                </Badge>
                                <Show when={target().hasSecret}>
                                  <Badge variant="outline">
                                    {tr("webhooks.signed")}
                                  </Badge>
                                </Show>
                                <Show when={!target().enabled}>
                                  <Badge variant="outline">
                                    {tr("webhooks.disabled")}
                                  </Badge>
                                </Show>
                              </div>
                              <p class="text-muted-foreground text-13px mt-0.5 truncate font-mono">
                                {target().url}
                              </p>
                              <div class="mt-2 flex flex-wrap gap-1.5">
                                <For each={target().events}>
                                  {(event) => (
                                    <Badge variant="ghost" class="border">
                                      {tr(`webhooks.event.${event}`)}
                                    </Badge>
                                  )}
                                </For>
                              </div>
                            </div>
                          </div>
                          <div class="flex shrink-0 items-center gap-2">
                            <Switch
                              aria-label={tr("webhooks.enabledLabel", {
                                name: target().name,
                              })}
                              checked={target().enabled}
                              disabled={toggle.isPending}
                              onCheckedChange={() => toggle.mutate(target())}
                            />
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={testing()}
                              onClick={() => void sendTest(target())}
                            >
                              <Icon icon={Send} />
                              {testing()
                                ? tr("webhooks.testing")
                                : tr("webhooks.test")}
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              aria-label={tr("webhooks.edit")}
                              title={tr("webhooks.edit")}
                              onClick={() => setEditing(target())}
                            >
                              <Icon icon={Pencil} />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              aria-label={tr("webhooks.delete")}
                              title={tr("webhooks.delete")}
                              class="text-destructive hover:text-destructive"
                              onClick={() => setRemoving(target())}
                            >
                              <Icon icon={Trash2} />
                            </Button>
                          </div>
                        </div>
                      </div>
                    )
                  }}
                </For>
              </SettingRows>
            </Show>
          )}
        </Show>
      </SettingsSubsection>

      <Show when={editing()} keyed>
        {(mode) => (
          <WebhookDialog
            target={mode === "new" ? null : mode}
            onClose={() => setEditing(null)}
            onSaved={() => {
              setEditing(null)
              void invalidate()
            }}
          />
        )}
      </Show>

      <AlertDialog
        open={removing() !== null}
        onOpenChange={(open) => {
          if (!open) setRemoving(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {tr("webhooks.deleteDialog.title")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {tr("webhooks.deleteDialog.description", {
                name: removing()?.name ?? "",
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={remove.isPending}
              onClick={() => {
                const target = removing()
                if (target) remove.mutate(target.id)
              }}
            >
              {tr("webhooks.deleteDialog.confirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsSections>
  )
}

function WebhookDialog(props: {
  target: WebhookTarget | null
  onClose: () => void
  onSaved: () => void
}) {
  const isEdit = () => props.target !== null
  const [error, setError] = createSignal<string | null>(null)
  const [saving, setSaving] = createSignal(false)

  const form = createForm<WebhookDraft>({
    defaultValues: props.target ? draftFromTarget(props.target) : emptyDraft(),
    onSubmit: async (values) => {
      setError(null)
      const trimmedSecret = values.secret.trim()
      const payload: WebhookTargetInput = {
        name: values.name.trim(),
        url: values.url.trim(),
        format: values.format,
        events: values.events,
        secret: trimmedSecret
          ? trimmedSecret
          : values.clearSecret
            ? null
            : undefined,
        enabled: values.enabled,
      }
      const checked = WebhookTargetInputSchema.safeParse(payload)
      if (!checked.success) {
        const message = checked.error.issues[0]?.message
        setError(message ? translateKnown(message) : tr("webhooks.saveFailed"))
        return
      }
      setSaving(true)
      try {
        if (props.target) {
          const updateInput: WebhookTargetUpdateInput = {
            ...checked.data,
            id: props.target.id,
          }
          await client.admin.webhooks.update(updateInput)
          toast.success(tr("webhooks.updated"))
        } else {
          await client.admin.webhooks.create(checked.data)
          toast.success(tr("webhooks.created"))
        }
        props.onSaved()
      } catch (cause) {
        setError(errorMessage(cause))
      } finally {
        setSaving(false)
      }
    },
  })

  const toggleEvent = (event: WebhookEvent, checked: boolean) => {
    const current = form.values().events
    const next = checked
      ? [...new Set([...current, event])]
      : current.filter((item) => item !== event)
    form.set("events", next)
  }

  const removableSecret = () =>
    Boolean(props.target?.hasSecret) && form.values().secret.trim() === ""

  const formatItems = () =>
    WEBHOOK_FORMATS.map((format) => ({
      value: format,
      label: tr(`webhooks.format.${format}`),
    }))

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) props.onClose()
      }}
    >
      <DialogContent class="sm:max-w-lg">
        <form
          class="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault()
            void form.submit()
          }}
        >
          <DialogHeader>
            <DialogTitle>
              {isEdit()
                ? tr("webhooks.dialog.editTitle")
                : tr("webhooks.dialog.createTitle")}
            </DialogTitle>
            <DialogDescription>
              {tr("webhooks.dialog.description")}
            </DialogDescription>
          </DialogHeader>

          <SettingRows>
            <SettingRow title={tr("webhooks.field.name")} layout="stack">
              {(ids) => (
                <Input
                  id={ids.controlId}
                  value={form.values().name}
                  placeholder={tr("webhooks.field.namePlaceholder")}
                  maxlength={80}
                  onValueChange={(value) => form.set("name", value)}
                />
              )}
            </SettingRow>
            <SettingRow title={tr("webhooks.field.url")} layout="stack">
              {(ids) => (
                <Input
                  id={ids.controlId}
                  type="url"
                  inputmode="url"
                  autocomplete="off"
                  spellcheck={false}
                  value={form.values().url}
                  placeholder={tr("webhooks.field.urlPlaceholder")}
                  maxlength={2048}
                  onValueChange={(value) => form.set("url", value)}
                />
              )}
            </SettingRow>
            <SettingRow title={tr("webhooks.field.format")} layout="side">
              {(ids) => (
                <Select<WebhookFormat>
                  items={formatItems()}
                  value={form.values().format}
                  onValueChange={(next) => {
                    if (next !== null) form.set("format", next)
                  }}
                >
                  <SelectTrigger id={ids.controlId} class="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <For each={WEBHOOK_FORMATS}>
                      {(format) => (
                        <SelectItem<WebhookFormat> value={format}>
                          {tr(`webhooks.format.${format}`)}
                        </SelectItem>
                      )}
                    </For>
                  </SelectContent>
                </Select>
              )}
            </SettingRow>
            <SettingRow title={tr("webhooks.field.events")} layout="stack">
              {() => (
                <div class="grid w-full grid-cols-1 gap-2 sm:grid-cols-2">
                  <For each={WEBHOOK_EVENTS}>
                    {(event) => {
                      const checked = () => form.values().events.includes(event)
                      return (
                        <label class="flex cursor-pointer items-center gap-2.5 text-sm">
                          <Checkbox
                            checked={checked()}
                            onCheckedChange={(value) =>
                              toggleEvent(event, Boolean(value))
                            }
                          />
                          <span>{tr(`webhooks.event.${event}`)}</span>
                        </label>
                      )
                    }}
                  </For>
                </div>
              )}
            </SettingRow>
            <SettingRow
              title={tr("webhooks.field.secret")}
              layout="stack"
              footer={
                <SettingNote>{tr("webhooks.field.secretHint")}</SettingNote>
              }
            >
              {(ids) => (
                <div class="relative w-full">
                  <Input
                    id={ids.controlId}
                    type="password"
                    autocomplete="new-password"
                    spellcheck={false}
                    maxlength={512}
                    value={form.values().secret}
                    placeholder={
                      props.target?.hasSecret && !form.values().clearSecret
                        ? tr("webhooks.field.secretSaved")
                        : tr("webhooks.field.secretPlaceholder")
                    }
                    class={cn(removableSecret() && "pr-11")}
                    onValueChange={(value) => {
                      form.set("secret", value)
                      if (value) form.set("clearSecret", false)
                    }}
                  />
                  <Show when={removableSecret()}>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={
                        form.values().clearSecret
                          ? tr("webhooks.field.secretKeep")
                          : tr("webhooks.field.secretClear")
                      }
                      title={
                        form.values().clearSecret
                          ? tr("webhooks.field.secretKeep")
                          : tr("webhooks.field.secretClear")
                      }
                      class={cn(
                        "absolute top-1/2 right-1 -translate-y-1/2",
                        !form.values().clearSecret &&
                          "text-destructive hover:text-destructive",
                      )}
                      onClick={() =>
                        form.set("clearSecret", !form.values().clearSecret)
                      }
                    >
                      <Icon icon={form.values().clearSecret ? Undo2 : Trash2} />
                    </Button>
                  </Show>
                </div>
              )}
            </SettingRow>
            <SettingRow title={tr("webhooks.field.enabled")} layout="inline">
              {(ids) => (
                <Switch
                  id={ids.controlId}
                  aria-labelledby={ids.labelId}
                  checked={form.values().enabled}
                  onCheckedChange={(checked) => form.set("enabled", checked)}
                />
              )}
            </SettingRow>
          </SettingRows>

          <Show when={error()}>
            {(message) => (
              <p role="alert" class="text-destructive text-sm">
                {message()}
              </p>
            )}
          </Show>

          <DialogFooter showCancelButton>
            <Button type="submit" disabled={saving()}>
              {saving()
                ? tr("webhooks.dialog.saving")
                : isEdit()
                  ? tr("webhooks.dialog.save")
                  : tr("webhooks.dialog.create")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

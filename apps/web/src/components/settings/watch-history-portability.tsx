import {
  HISTORY_IMPORT_FORMATS,
  type HistoryExportFormat,
  type HistoryImportFormat,
  type HistoryImportResult,
} from "@matinee/contracts"
import { useMutation, useQueryClient } from "@tanstack/solid-query"
import { ChevronDown, Download, Upload } from "lucide"
import { createSignal, For, Show } from "solid-js"

import { tr } from "@/i18n"
import { Button, buttonVariants } from "@/kit/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/kit/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/kit/dropdown-menu"
import { Field, FieldLabel } from "@/kit/field"
import { Icon } from "@/kit/icon"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/kit/select"
import { Spinner } from "@/kit/spinner"
import { toast } from "@/kit/toast"
import { formatCount } from "@/lib/format"
import { client, errorMessage } from "@/lib/rpc"
import { invalidateViewerState } from "@/lib/viewer-state"

import { SettingNote, SettingsSubsection } from "./settings-panel"

function downloadText(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = filename
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Export (JSON / CSV) and Import buttons, shared by Settings and Watch History. */
export function HistoryPortabilityActions(props: {
  canExport?: boolean
  canImport?: boolean
  compact?: boolean
}) {
  const [importOpen, setImportOpen] = createSignal(false)
  const exportHistory = useMutation(() => ({
    mutationFn: (format: HistoryExportFormat) =>
      client.profiles.exportHistory({ format }),
    onSuccess: (res) => {
      downloadText(res.content, res.filename, res.mimeType)
      toast.success(
        tr("account.history.exportSucceeded", {
          count: res.count,
          format: res.format.toUpperCase(),
        }),
      )
    },
    onError: (error) => {
      toast.error(tr("account.history.exportFailed"), {
        description: errorMessage(error),
      })
    },
  }))

  const canExport = () => props.canExport !== false
  const canImport = () => props.canImport !== false

  return (
    <>
      <div class="flex flex-wrap items-center gap-2">
        <Show when={canExport()}>
          <DropdownMenu>
            <DropdownMenuTrigger
              class={buttonVariants({
                variant: "secondary",
                size: props.compact ? "sm" : "default",
              })}
              disabled={exportHistory.isPending}
            >
              <Show
                when={!exportHistory.isPending}
                fallback={<Spinner class="size-4" />}
              >
                <Icon icon={Download} class="size-4" />
              </Show>
              {tr("account.history.export")}
              <Icon icon={ChevronDown} class="size-3.5 opacity-70" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => exportHistory.mutate("json")}>
                {tr("account.history.exportJson")}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => exportHistory.mutate("csv")}>
                {tr("account.history.exportCsv")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </Show>
        <Show when={canImport()}>
          <Button
            variant="secondary"
            size={props.compact ? "sm" : "default"}
            onClick={() => setImportOpen(true)}
          >
            <Icon icon={Upload} class="size-4" />
            {tr("account.history.import")}
          </Button>
        </Show>
      </div>
      <Show when={importOpen()}>
        <ImportHistoryDialog open={importOpen()} onOpenChange={setImportOpen} />
      </Show>
    </>
  )
}

/** Watch history export/import subsection in Settings → Account. */
export function WatchHistoryPortabilitySection(props: {
  canExport: boolean
  canImport: boolean
}) {
  return (
    <Show when={props.canExport || props.canImport}>
      <SettingsSubsection
        id="watch-history"
        title={tr("account.history.title")}
      >
        <SettingNote>{tr("account.history.description")}</SettingNote>
        <HistoryPortabilityActions
          canExport={props.canExport}
          canImport={props.canImport}
        />
      </SettingsSubsection>
    </Show>
  )
}

function ImportHistoryDialog(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const queryClient = useQueryClient()
  const [format, setFormat] = createSignal<HistoryImportFormat>("auto")
  const [fileName, setFileName] = createSignal<string | null>(null)
  const [fileText, setFileText] = createSignal<string>("")
  const [result, setResult] = createSignal<HistoryImportResult | null>(null)
  let fileInput: HTMLInputElement | undefined

  const formatLabel = (value: HistoryImportFormat) =>
    tr(`account.history.format.${value}`)

  const submit = useMutation(() => ({
    mutationFn: (input: { data: string; format: HistoryImportFormat }) =>
      client.profiles.importHistory(input),
    onSuccess: async (res) => {
      setResult(res)
      if (res.imported > 0) {
        await invalidateViewerState(queryClient)
      }
      toast.success(
        tr("account.history.importSucceeded", { count: res.imported }),
      )
    },
    onError: (error) => {
      toast.error(tr("account.history.importFailed"), {
        description: errorMessage(error),
      })
    },
  }))

  const onFilePick = async (file: File | undefined) => {
    if (!file) return
    setResult(null)
    setFileName(file.name)
    try {
      setFileText(await file.text())
    } catch (cause) {
      setFileName(null)
      setFileText("")
      toast.error(tr("account.history.importFailed"), {
        description: errorMessage(cause),
      })
    }
  }

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent class="max-h-[calc(100dvh-4rem)] gap-5 overflow-y-auto p-6 sm:max-w-md">
        <DialogHeader>
          <DialogTitle class="text-lg leading-7 font-semibold">
            {tr("account.history.importTitle")}
          </DialogTitle>
          <DialogDescription>
            {tr("account.history.importDescription")}
          </DialogDescription>
        </DialogHeader>

        <div class="flex flex-col gap-4">
          <Field>
            <FieldLabel>{tr("account.history.formatLabel")}</FieldLabel>
            <Select<HistoryImportFormat>
              value={format()}
              onValueChange={(next) => {
                if (next !== null) setFormat(next)
              }}
            >
              <SelectTrigger class="w-full">
                <SelectValue>{formatLabel(format())}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <For each={HISTORY_IMPORT_FORMATS}>
                  {(entry) => (
                    <SelectItem<HistoryImportFormat>
                      value={entry}
                      label={formatLabel(entry)}
                    >
                      {formatLabel(entry)}
                    </SelectItem>
                  )}
                </For>
              </SelectContent>
            </Select>
          </Field>

          <Field>
            <FieldLabel>{tr("account.history.fileLabel")}</FieldLabel>
            <input
              ref={(el) => (fileInput = el)}
              type="file"
              accept=".json,.csv,application/json,text/csv"
              class="sr-only"
              onChange={(event) => {
                const file = event.currentTarget.files?.[0]
                void onFilePick(file)
              }}
            />
            <div class="flex items-center gap-3">
              <Button
                type="button"
                variant="outline"
                onClick={() => fileInput?.click()}
              >
                <Icon icon={Upload} class="size-4" />
                {tr("account.history.chooseFile")}
              </Button>
              <span class="text-muted-foreground min-w-0 flex-1 truncate text-sm">
                {fileName() ?? tr("account.history.noFile")}
              </span>
            </div>
          </Field>

          <Show when={result()}>
            {(res) => (
              <div class="bg-foreground/[0.03] flex flex-col gap-2 rounded-lg border p-3.5 text-sm">
                <dl class="grid grid-cols-2 gap-x-4 gap-y-1.5">
                  <dt class="text-muted-foreground">
                    {tr("account.history.result.matched")}
                  </dt>
                  <dd class="text-right font-medium">
                    {formatCount(res().matched)}
                  </dd>
                  <dt class="text-muted-foreground">
                    {tr("account.history.result.imported")}
                  </dt>
                  <dd class="text-right font-medium">
                    {formatCount(res().imported)}
                  </dd>
                  <dt class="text-muted-foreground">
                    {tr("account.history.result.skipped")}
                  </dt>
                  <dd class="text-right font-medium">
                    {formatCount(res().skipped)}
                  </dd>
                  <dt class="text-muted-foreground">
                    {tr("account.history.result.unmatched")}
                  </dt>
                  <dd class="text-right font-medium">
                    {formatCount(res().unmatched.length)}
                  </dd>
                </dl>
                <Show when={res().unmatched.length > 0}>
                  <details class="mt-1">
                    <summary class="text-muted-foreground hover:text-foreground cursor-pointer text-xs font-medium">
                      {tr("account.history.result.showUnmatched", {
                        count: res().unmatched.length,
                      })}
                    </summary>
                    <ul class="text-muted-foreground mt-2 max-h-36 list-disc space-y-0.5 overflow-y-auto pl-4 text-xs">
                      <For each={res().unmatched}>
                        {(label) => <li>{label}</li>}
                      </For>
                    </ul>
                  </details>
                </Show>
              </div>
            )}
          </Show>
        </div>

        <DialogFooter showCancelButton class="-mx-6 -mb-6 px-6 py-4">
          <Button
            type="button"
            disabled={!fileText() || submit.isPending}
            onClick={() =>
              submit.mutate({ data: fileText(), format: format() })
            }
          >
            <Show when={submit.isPending} fallback={<Icon icon={Upload} />}>
              <Spinner class="size-4" />
            </Show>
            {tr("account.history.importAction")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

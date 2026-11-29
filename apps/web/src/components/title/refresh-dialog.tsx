import type { RefreshMode, TitleSummary } from "@matinee/contracts"
import { cn } from "@matinee/ui/lib/utils"
import { useMutation, useQueryClient } from "@tanstack/solid-query"
import { RefreshCw } from "lucide"
import { createSignal, For, Show } from "solid-js"

import { invalidateTitleData } from "@/components/identify-dialog"
import { tr } from "@/i18n"
import { Button } from "@/kit/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/kit/dialog"
import { Icon } from "@/kit/icon"
import { Spinner } from "@/kit/spinner"
import { toast } from "@/kit/toast"
import { client, errorMessage } from "@/lib/rpc"

/** Whose metadata to refresh: the title, one season, or one episode. */
export type RefreshTarget =
  | { kind: "title" }
  | { kind: "season"; season: number }
  | { kind: "episode"; season: number; episode: number }

const MODES: readonly RefreshMode[] = ["unlocked", "missing", "images", "all"]

function modeTitle(mode: RefreshMode): string {
  switch (mode) {
    case "unlocked":
      return tr("title.refresh.mode.unlocked.label")
    case "missing":
      return tr("title.refresh.mode.missing.label")
    case "images":
      return tr("title.refresh.mode.images.label")
    case "all":
      return tr("title.refresh.mode.all.label")
  }
}

function modeDescription(mode: RefreshMode, providerName: string): string {
  switch (mode) {
    case "unlocked":
      return tr("title.refresh.mode.unlocked.description", {
        provider: providerName,
      })
    case "missing":
      return tr("title.refresh.mode.missing.description")
    case "images":
      return tr("title.refresh.mode.images.description")
    case "all":
      return tr("title.refresh.mode.all.description", {
        provider: providerName,
      })
  }
}

/**
 * Pick how metadata should be refreshed for a title, season, or episode
 * (fill missing only, replace unlocked, images only, or replace all).
 */
export function RefreshDialog(props: {
  title: TitleSummary
  target: RefreshTarget
  /** Readable label for the title, season, or episode being refreshed. */
  name: string
  providerName: string
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const queryClient = useQueryClient()
  const [mode, setMode] = createSignal<RefreshMode>("unlocked")

  const refresh = useMutation(() => ({
    mutationFn: (selected: RefreshMode) => {
      const target = props.target
      return client.titles.refresh({
        id: props.title.id,
        mode: selected,
        season: target.kind === "title" ? undefined : target.season,
        episode: target.kind === "episode" ? target.episode : undefined,
      })
    },
    onSuccess: async () => {
      await invalidateTitleData(queryClient)
      toast.success(tr("title.refresh.done", { name: props.name }), {
        description: tr("title.refresh.doneDescription", {
          provider: props.providerName,
        }),
      })
      props.onOpenChange(false)
    },
    onError: (error: Error) =>
      toast.error(tr("title.refresh.error"), {
        description: errorMessage(error),
      }),
  }))

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent class="flex flex-col gap-5 p-6 sm:max-w-lg [&_[data-slot=dialog-close]]:top-4 [&_[data-slot=dialog-close]]:right-4">
        <DialogHeader>
          <DialogTitle class="text-lg leading-7 font-semibold">
            {tr("title.refresh.dialogTitle")}
          </DialogTitle>
          <DialogDescription>
            {tr("title.refresh.dialogDescription", {
              name: props.name,
              provider: props.providerName,
            })}
          </DialogDescription>
        </DialogHeader>

        <div
          role="radiogroup"
          aria-label={tr("title.refresh.modeLabel")}
          class="flex flex-col gap-2"
        >
          <For each={MODES}>
            {(option) => {
              const selected = () => mode() === option
              return (
                <button
                  type="button"
                  role="radio"
                  aria-checked={selected() ? "true" : "false"}
                  disabled={refresh.isPending}
                  onClick={() => setMode(option)}
                  class={cn(
                    "focus-visible:ring-ring flex items-start gap-3 rounded-lg border px-3.5 py-3 text-left transition-colors outline-none focus-visible:ring-2 disabled:opacity-60",
                    selected()
                      ? option === "all"
                        ? "border-destructive/60 bg-destructive/5"
                        : "border-primary bg-primary/10"
                      : "border-foreground/10 hover:border-foreground/25 hover:bg-foreground/[0.04]",
                  )}
                >
                  <span
                    class={cn(
                      "mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border",
                      selected()
                        ? option === "all"
                          ? "border-destructive"
                          : "border-primary"
                        : "border-muted-foreground/50",
                    )}
                  >
                    <Show when={selected()}>
                      <span
                        class={cn(
                          "size-2 rounded-full",
                          option === "all" ? "bg-destructive" : "bg-primary",
                        )}
                      />
                    </Show>
                  </span>
                  <span class="min-w-0 flex-1">
                    <span class="block text-sm leading-5 font-medium">
                      {modeTitle(option)}
                    </span>
                    <span class="text-muted-foreground text-13px mt-0.5 block leading-5">
                      {modeDescription(option, props.providerName)}
                    </span>
                  </span>
                </button>
              )
            }}
          </For>
        </div>

        <DialogFooter class="gap-2 sm:justify-end">
          <Button
            type="button"
            variant="ghost"
            disabled={refresh.isPending}
            onClick={() => props.onOpenChange(false)}
          >
            {tr("common.cancel")}
          </Button>
          <Button
            type="button"
            variant={mode() === "all" ? "destructive" : "default"}
            disabled={refresh.isPending}
            onClick={() => refresh.mutate(mode())}
          >
            <Show when={refresh.isPending} fallback={<Icon icon={RefreshCw} />}>
              <Spinner />
            </Show>
            {tr("title.refresh.submit")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

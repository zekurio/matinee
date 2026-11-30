import { STATS_RANGES, type StatsRange } from "@matinee/contracts"
import { CalendarDays, X } from "lucide"
import { createSignal, For, Show } from "solid-js"

import { chipClass } from "@/components/chips"
import { tr } from "@/i18n"
import { Button } from "@/kit/button"
import { Field, FieldLabel } from "@/kit/field"
import { Icon } from "@/kit/icon"
import { Input } from "@/kit/input"
import { Popover, PopoverContent, PopoverTrigger } from "@/kit/popover"
import { customRangeLabel, hasCustomRange, rangeName } from "@/lib/stats"

// Phones scroll the row sideways, out to the screen edge; wider screens wrap it.
const chipRow =
  "-mx-4 flex [scrollbar-width:none] items-center gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0 [&::-webkit-scrollbar]:hidden"

function todayIso(): string {
  const now = new Date()
  const month = String(now.getMonth() + 1).padStart(2, "0")
  const day = String(now.getDate()).padStart(2, "0")
  return `${now.getFullYear()}-${month}-${day}`
}

/** Chips for how far back statistics look, with optional custom & Year-in-Review dates. */
export function RangePicker(props: {
  value: StatsRange
  onChange: (range: StatsRange) => void
  from?: string
  to?: string
  onCustomRange?: (from: string | undefined, to: string | undefined) => void
  class?: string
}) {
  const [open, setOpen] = createSignal(false)
  const [draftFrom, setDraftFrom] = createSignal(props.from ?? "")
  const [draftTo, setDraftTo] = createSignal(props.to ?? "")

  const customActive = () => hasCustomRange(props.from, props.to)
  const currentYear = new Date().getFullYear()
  const recentYears = [currentYear, currentYear - 1, currentYear - 2]

  const syncDraft = (nextOpen: boolean) => {
    if (nextOpen) {
      setDraftFrom(props.from ?? "")
      setDraftTo(props.to ?? "")
    }
    setOpen(nextOpen)
  }

  const applyYear = (year: number) => {
    props.onCustomRange?.(`${year}-01-01`, `${year}-12-31`)
    setOpen(false)
  }

  const applyCustom = () => {
    const nextFrom = draftFrom().trim() || undefined
    const nextTo = draftTo().trim() || undefined
    props.onCustomRange?.(nextFrom, nextTo)
    setOpen(false)
  }

  const clearCustom = () => {
    setDraftFrom("")
    setDraftTo("")
    props.onCustomRange?.(undefined, undefined)
    setOpen(false)
  }

  return (
    <div
      role="group"
      aria-label={tr("stats.range.label")}
      class={[chipRow, props.class]}
    >
      <For each={STATS_RANGES}>
        {(range) => {
          const active = () => !customActive() && range === props.value
          return (
            <button
              type="button"
              aria-pressed={active() ? "true" : "false"}
              onClick={() => props.onChange(range)}
              class={chipClass(active())}
            >
              {rangeName(range)}
            </button>
          )
        }}
      </For>
      <Show when={props.onCustomRange}>
        <Popover open={open()} onOpenChange={syncDraft}>
          <PopoverTrigger
            aria-pressed={customActive() ? "true" : "false"}
            class={[
              chipClass(customActive()),
              "inline-flex items-center gap-1.5",
            ]}
          >
            <Icon icon={CalendarDays} class="size-3.5 shrink-0" />
            <span>
              {customActive()
                ? customRangeLabel(props.from, props.to)
                : tr("stats.range.custom")}
            </span>
          </PopoverTrigger>
          <PopoverContent align="end" class="w-76 gap-3.5 p-3.5">
            <div class="flex flex-col gap-1.5">
              <p class="text-muted-foreground text-xs font-medium">
                {tr("stats.range.yearInReview")}
              </p>
              <div class="flex flex-wrap gap-1.5">
                <For each={recentYears}>
                  {(year) => {
                    const selected = () =>
                      props.from === `${year}-01-01` &&
                      props.to === `${year}-12-31`
                    return (
                      <button
                        type="button"
                        onClick={() => applyYear(year)}
                        class={chipClass(selected())}
                      >
                        {String(year)}
                      </button>
                    )
                  }}
                </For>
              </div>
            </div>

            <form
              class="flex flex-col gap-3 border-t pt-3"
              onSubmit={(event) => {
                event.preventDefault()
                applyCustom()
              }}
            >
              <div class="grid grid-cols-2 gap-2.5">
                <Field>
                  <FieldLabel class="text-xs">
                    {tr("stats.range.from")}
                  </FieldLabel>
                  <Input
                    type="date"
                    max={todayIso()}
                    value={draftFrom()}
                    onInput={(event) => setDraftFrom(event.currentTarget.value)}
                  />
                </Field>
                <Field>
                  <FieldLabel class="text-xs">
                    {tr("stats.range.to")}
                  </FieldLabel>
                  <Input
                    type="date"
                    max={todayIso()}
                    value={draftTo()}
                    onInput={(event) => setDraftTo(event.currentTarget.value)}
                  />
                </Field>
              </div>
              <div class="flex items-center justify-end gap-2">
                <Show when={customActive() || draftFrom() || draftTo()}>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={clearCustom}
                  >
                    <Icon icon={X} class="size-3.5" />
                    {tr("stats.range.clear")}
                  </Button>
                </Show>
                <Button
                  type="submit"
                  size="sm"
                  disabled={!draftFrom().trim() && !draftTo().trim()}
                >
                  {tr("stats.range.apply")}
                </Button>
              </div>
            </form>
          </PopoverContent>
        </Popover>
      </Show>
    </div>
  )
}

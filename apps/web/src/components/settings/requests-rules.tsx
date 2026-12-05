import type {
  DescribedField,
  FulfilmentConnection,
  FulfilmentLanding,
  FulfilmentRule,
  FulfilmentRuleChoices,
  FulfilmentSourceDescription,
} from "@matinee/contracts"
import type { JSX } from "@solidjs/web"
import { useMutation, useQuery, useQueryClient } from "@tanstack/solid-query"
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from "lucide"
import { createSignal, For, Match, Show, Switch } from "solid-js"

import { ConfirmDialog } from "@/components/confirm-dialog"
import { perLocale, tr, translateKnown } from "@/i18n"
import { Button } from "@/kit/button"
import { Icon } from "@/kit/icon"
import { toast } from "@/kit/toast"
import { createDialogState } from "@/lib/dialog-state"
import { client, errorMessage, orpc } from "@/lib/rpc"

import { shownValue } from "./connection-fields"
import { RuleDialog } from "./rule-dialog"

const lists = perLocale(
  (locale) => new Intl.ListFormat(locale, { type: "conjunction" }),
)

/** A library in bold, then what else says how a title gets there. */
export function Destination(props: {
  /** Null when the folder is in no library, or in one the account can't see. */
  library: string | null
  /** The folder is in a library the account can't see. */
  hidden: boolean
  rest: (JSX.Element | null)[]
}) {
  const shown = () => props.rest.filter((part) => part !== null && part !== "")
  return (
    <span class="min-w-0 break-words">
      <Switch
        fallback={
          <span class="text-warning">{tr("connections.card.nowhere")}</span>
        }
      >
        <Match when={props.library}>
          {(library) => <span class="font-medium">{library()}</span>}
        </Match>
        <Match when={props.hidden}>
          <span class="text-muted-foreground font-medium">
            {tr("connections.card.hidden")}
          </span>
        </Match>
      </Switch>
      <For each={shown()}>
        {(part) => (
          <span class="text-muted-foreground">
            {" · "}
            {part}
          </span>
        )}
      </For>
    </span>
  )
}

/** A connection's override rules, in the order they win a tie. */
export function ConnectionRules(props: {
  connection: FulfilmentConnection
  source: FulfilmentSourceDescription
  /** The settings a rule can change. Unset until the server answers. */
  fields: DescribedField[] | undefined
  /** What this account may do with the rules. */
  may: { create: boolean; update: boolean; remove: boolean }
}) {
  const queryClient = useQueryClient()
  const kind = () => props.source.kinds[0] ?? "movie"
  const rules = useQuery(() =>
    orpc.admin.fulfilment.rules.queryOptions({
      input: { connectionId: props.connection.id },
    }),
  )
  const choices = useQuery(() =>
    orpc.admin.fulfilment.ruleChoices.queryOptions({ input: { kind: kind() } }),
  )
  const choiceData = () => (choices.isSuccess ? choices.data : undefined)
  const editDialog = createDialogState<{ rule?: FulfilmentRule }>({})
  const [removing, setRemoving] = createSignal<FulfilmentRule | null>(null)
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: orpc.admin.fulfilment.key() })
  const reorder = useMutation(() => {
    const connectionId = props.connection.id
    return {
      mutationFn: (ids: string[]) =>
        client.admin.fulfilment.reorderRules({ connectionId, ids }),
      onSuccess: refresh,
      onError: (error: Error) => toast.error(errorMessage(error)),
    }
  })
  const remove = useMutation(() => ({
    mutationFn: (id: string) => client.admin.fulfilment.removeRule({ id }),
    onSuccess: async () => {
      setRemoving(null)
      await refresh()
    },
    onError: (error) => toast.error(errorMessage(error)),
  }))
  const list = () => (rules.isSuccess ? rules.data : [])
  const move = (index: number, by: number) => {
    const ids = list().map((rule) => rule.id)
    const [moved] = ids.splice(index, 1)
    if (!moved) return
    ids.splice(index + by, 0, moved)
    void reorder.mutate(ids)
  }

  return (
    <div class="flex flex-col gap-2 border-t px-4 py-3">
      <div class="flex items-center justify-between gap-3">
        <h5 class="text-13px font-medium">{tr("connections.rules.title")}</h5>
        <Show when={props.connection.editable && props.may.create}>
          <Button
            variant="ghost"
            size="sm"
            disabled={!props.fields}
            onClick={() => editDialog.show({})}
          >
            <Icon icon={Plus} />
            {tr("connections.rules.add")}
          </Button>
        </Show>
      </div>
      <Show when={list().length > 0}>
        <ol class="flex flex-col divide-y rounded-lg border">
          <For each={list()} keyed={(rule) => rule.id}>
            {(rule, index) => (
              <li class="flex items-start gap-2 py-2 pr-1.5 pl-3">
                <span class="text-muted-foreground text-13px w-4 shrink-0 pt-px">
                  {index() + 1}
                </span>
                <RuleSummary
                  rule={rule()}
                  fields={props.fields}
                  choices={choiceData()}
                  landings={props.connection.landings}
                />
                <Show
                  when={
                    props.connection.editable &&
                    (props.may.update || props.may.remove)
                  }
                >
                  <div class="flex shrink-0 items-center self-center">
                    <Show when={props.may.update}>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={tr("connections.rules.up")}
                        disabled={index() === 0 || reorder.isPending}
                        onClick={() => move(index(), -1)}
                      >
                        <Icon icon={ArrowUp} />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={tr("connections.rules.down")}
                        disabled={
                          index() === list().length - 1 || reorder.isPending
                        }
                        onClick={() => move(index(), 1)}
                      >
                        <Icon icon={ArrowDown} />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={tr("connections.rules.edit")}
                        disabled={!props.fields}
                        onClick={() => editDialog.show({ rule: rule() })}
                      >
                        <Icon icon={Pencil} />
                      </Button>
                    </Show>
                    <Show when={props.may.remove}>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={tr("connections.rules.delete")}
                        class="text-destructive hover:text-destructive"
                        onClick={() => setRemoving(rule())}
                      >
                        <Icon icon={Trash2} />
                      </Button>
                    </Show>
                  </div>
                </Show>
              </li>
            )}
          </For>
        </ol>
      </Show>
      <Show
        when={
          props.connection.editable &&
          (props.may.create || props.may.update) &&
          props.fields
        }
      >
        {(fields) => (
          <RuleDialog
            connection={props.connection}
            kind={kind()}
            fields={fields()}
            choices={choiceData()}
            rule={editDialog.value().rule}
            open={editDialog.open()}
            onOpenChange={editDialog.setOpen}
          />
        )}
      </Show>
      <ConfirmDialog
        open={removing() !== null}
        title={tr("connections.rules.delete.title")}
        description={tr("connections.rules.delete.description")}
        confirmLabel={tr("connections.rules.delete.confirm")}
        destructive
        pending={remove.isPending}
        onConfirm={() => {
          const rule = removing()
          if (rule) void remove.mutate(rule.id)
        }}
        onClose={() => setRemoving(null)}
      />
    </div>
  )
}

/** A rule's conditions, then what it changes, each by name. */
function RuleSummary(props: {
  rule: FulfilmentRule
  fields: DescribedField[] | undefined
  choices: FulfilmentRuleChoices | undefined
  landings: FulfilmentLanding[]
}) {
  return (
    <Show
      when={props.fields !== undefined && props.choices !== undefined}
      fallback={
        <p class="text-13px text-muted-foreground min-w-0 flex-1 leading-5">
          {tr("connections.rules.summaryPending")}
        </p>
      }
    >
      <RuleParts
        rule={props.rule}
        fields={props.fields ?? []}
        choices={props.choices}
        landings={props.landings}
      />
    </Show>
  )
}

function RuleParts(props: {
  rule: FulfilmentRule
  fields: DescribedField[]
  choices: FulfilmentRuleChoices | undefined
  landings: FulfilmentLanding[]
}) {
  const named = <T,>(
    ids: T[],
    list: { id: T; name: string }[] | undefined,
  ): string =>
    lists().format(
      ids.map(
        (id) =>
          list?.find((entry) => entry.id === id)?.name ??
          tr("connections.rules.unknownChoice"),
      ),
    )
  const conditions = () => {
    const rule = props.rule
    const choices = props.choices
    return [
      rule.users.length > 0 && {
        label: tr("connections.rules.users"),
        value: named(rule.users, choices?.users),
      },
      rule.genres.length > 0 && {
        label: tr("connections.rules.genres"),
        value: named(rule.genres, choices?.genres),
      },
      rule.languages.length > 0 && {
        label: tr("connections.rules.languages"),
        value: named(rule.languages, choices?.languages),
      },
      rule.keywords.length > 0 && {
        label: tr("connections.rules.keywords"),
        value: lists().format(rule.keywords.map((keyword) => keyword.name)),
      },
    ].filter((entry) => entry !== false)
  }
  const known = () =>
    props.fields.filter((each) => Object.hasOwn(props.rule.settings, each.key))
  const folder = () => {
    const folderField = known().find((each) => each.folder)
    if (!folderField?.folder) return null
    const landing = props.landings.find(
      (each) =>
        each.folder ===
          shownValue(undefined, props.rule.settings, folderField.key)[0] &&
        each.kind === folderField.folder,
    )
    return {
      library: landing?.library?.name ?? null,
      hidden: landing?.hidden ?? false,
    }
  }
  const settings = () =>
    known().map((field): JSX.Element => {
      const shown = lists().format(
        shownValue(field, props.rule.settings, field.key),
      )
      if (field.folder || field.key === "qualityProfileId") return shown
      return (
        <>
          {translateKnown(field.label)}{" "}
          <span class="text-foreground">{shown}</span>
        </>
      )
    })
  return (
    <div class="text-13px flex min-w-0 flex-1 flex-col gap-0.5 leading-5">
      <p class="min-w-0 break-words">
        <For each={conditions()} keyed={(entry) => entry.label}>
          {(entry, index) => (
            <span>
              <Show when={index() > 0}>
                <span class="text-muted-foreground"> · </span>
              </Show>
              <span class="text-muted-foreground">{entry().label} </span>
              {entry().value}
            </span>
          )}
        </For>
      </p>
      <Show
        when={folder()}
        fallback={
          <p class="text-muted-foreground min-w-0 break-words">
            <For each={settings()}>
              {(part, index) => (
                <span>
                  <Show when={index() > 0}>{" · "}</Show>
                  {part}
                </span>
              )}
            </For>
          </p>
        }
      >
        {(place) => (
          <Destination
            library={place().library}
            hidden={place().hidden}
            rest={settings()}
          />
        )}
      </Show>
    </div>
  )
}

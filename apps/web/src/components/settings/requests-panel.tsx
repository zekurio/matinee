import type {
  FulfilmentConnection,
  FulfilmentLanding,
  FulfilmentSourceDescription,
  Library,
} from "@matinee/contracts"
import { cn } from "@matinee/ui/lib/utils"
import { useMutation, useQuery, useQueryClient } from "@tanstack/solid-query"
import { useRouteContext } from "@tanstack/solid-router"
import {
  Cable,
  CircleCheck,
  Ellipsis,
  OctagonX,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide"
import { createSignal, For, Match, Show, Switch } from "solid-js"

import { libraryIcons } from "@/components/app-shell"
import { ConfirmDialog } from "@/components/confirm-dialog"
import { RetryBanner } from "@/components/load-error"
import { perLocale, tr, translateKnown } from "@/i18n"
import { trRich } from "@/i18n/solid"
import { Badge } from "@/kit/badge"
import { Button, buttonVariants } from "@/kit/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/kit/dropdown-menu"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/kit/empty"
import { Icon } from "@/kit/icon"
import { Skeleton } from "@/kit/skeleton"
import { Spinner } from "@/kit/spinner"
import { toast } from "@/kit/toast"
import { can } from "@/lib/permissions"
import { client, errorMessage, orpc } from "@/lib/rpc"

import {
  CONNECTION_TEST,
  ConnectionDialog,
  KeyVariable,
} from "./connection-dialog"
import { shownValue } from "./connection-fields"
import { fetching } from "./query-state"
import { ConnectionRules, Destination } from "./requests-rules"
import {
  RowIcon,
  SettingRows,
  SettingsSections,
  SettingsSubsection,
} from "./settings-panel"

const lists = perLocale(
  (locale) => new Intl.ListFormat(locale, { type: "conjunction" }),
)

const rowMenuButton = cn(
  buttonVariants({ variant: "ghost", size: "icon" }),
  "text-muted-foreground hover:text-foreground data-open:text-foreground",
)

/**
 * Settings → Requests: the connections approved requests go through,
 * each with what it sends and where that lands, and its override rules;
 * then, for each library, which connection fills it.
 */
export function RequestsPanel() {
  const context = useRouteContext({ from: "/_authed" })
  const sources = useQuery(() => orpc.admin.fulfilment.sources.queryOptions())
  const connections = useQuery(() =>
    orpc.admin.fulfilment.connections.queryOptions(),
  )
  const libraries = useQuery(() => orpc.libraries.list.queryOptions())
  const sourceList = () => (sources.isSuccess ? sources.data : undefined)
  const connectionList = () =>
    connections.isSuccess ? connections.data : undefined
  // Reading the panel takes `fulfilment.read` alone. Each control follows
  // the permission its call names, as the app's connections page does.
  const may = () => ({
    // The editor asks a source for its choices with `options`, which takes
    // update too, so adding one needs both.
    add:
      can(context().user, "fulfilment.create") &&
      can(context().user, "fulfilment.update"),
    test: can(context().user, "fulfilment.update"),
    edit: can(context().user, "fulfilment.update"),
    remove: can(context().user, "fulfilment.delete"),
  })
  // Kept after the dialog closes, so its words stay put as it fades.
  const [editing, setEditing] = createSignal<{
    connection?: FulfilmentConnection
  }>({})
  const [editOpen, setEditOpen] = createSignal(false)
  const edit = (connection?: FulfilmentConnection) => {
    setEditing({ connection })
    setEditOpen(true)
  }

  // Outline beside the section's title, filled as an empty list's one action.
  const addButton = (variant: "default" | "outline") =>
    may().add ? (
      <Button variant={variant} onClick={() => edit()} disabled={!sourceList()}>
        <Icon icon={Plus} />
        {tr("connections.add")}
      </Button>
    ) : undefined

  return (
    <SettingsSections>
      <SettingsSubsection
        id="connections"
        title={tr("connections.title")}
        action={connectionList()?.length ? addButton("outline") : undefined}
      >
        <Switch>
          <Match when={connections.isPending || sources.isPending}>
            <Skeleton class="h-32 rounded-xl" />
          </Match>
          <Match when={connections.isError || sources.isError}>
            <RetryBanner
              message={tr("connections.loadFailed", {
                error: errorMessage(connections.error ?? sources.error),
              })}
              retryLabel={tr("connections.retry")}
              onRetry={() => {
                void connections.refetch()
                void sources.refetch()
              }}
            />
          </Match>
          <Match when={connectionList()?.length === 0}>
            <Empty class="border border-dashed">
              <EmptyHeader>
                <EmptyTitle>{tr("connections.empty.title")}</EmptyTitle>
                <EmptyDescription>
                  {tr("connections.empty.description")}
                </EmptyDescription>
              </EmptyHeader>
              <Show when={may().add}>
                <EmptyContent>{addButton("default")}</EmptyContent>
              </Show>
            </Empty>
          </Match>
          <Match when={true}>
            <div class="flex flex-col gap-3">
              <For
                each={connectionList() ?? []}
                keyed={(connection) => connection.id}
              >
                {(connection) => (
                  <ConnectionCard
                    connection={connection()}
                    source={sourceList()?.find(
                      (s) => s.id === connection().source,
                    )}
                    may={may()}
                    onEdit={() => edit(connection())}
                  />
                )}
              </For>
            </div>
          </Match>
        </Switch>
      </SettingsSubsection>

      <LibraryCoverage
        libraries={libraries.isSuccess ? libraries.data : undefined}
        connections={connectionList()}
      />

      <Show when={sourceList()}>
        {(list) => (
          <ConnectionDialog
            connection={editing().connection}
            sources={list()}
            connections={connectionList() ?? []}
            open={editOpen()}
            onOpenChange={setEditOpen}
          />
        )}
      </Show>
    </SettingsSections>
  )
}

/** The choices a saved connection offers, for naming what it sends. */
function useConnectionChoices(connection: () => FulfilmentConnection) {
  return useQuery(() => ({
    ...orpc.admin.fulfilment.options.queryOptions({
      input: {
        id: connection().id,
        source: connection().source,
        slug: connection().slug,
        settings: connection().settings,
      },
    }),
    retry: false,
    staleTime: 60_000,
  }))
}

/**
 * A saved connection, tested each time the panel opens and again after
 * each edit, so one that stopped answering shows it here.
 */
function ConnectionCard(props: {
  connection: FulfilmentConnection
  source: FulfilmentSourceDescription | undefined
  /** What this account may do with it. */
  may: { add: boolean; test: boolean; edit: boolean; remove: boolean }
  onEdit: () => void
}) {
  const queryClient = useQueryClient()
  const [confirming, setConfirming] = createSignal(false)
  // The callbacks run outside tracking, so the options read the connection.
  const test = useQuery(() => {
    const id = props.connection.id
    return {
      // A new key for each version of the connection, so an edit tests again.
      queryKey: [CONNECTION_TEST, id, JSON.stringify(props.connection)],
      queryFn: () => client.admin.fulfilment.test({ id }).then(() => true),
      enabled: props.may.test,
      retry: false,
      staleTime: 60_000,
    }
  })
  const choices = useConnectionChoices(() => props.connection)
  const choiceData = () => (choices.isSuccess ? choices.data : undefined)
  const remove = useMutation(() => {
    const { id, name } = props.connection
    return {
      mutationFn: () => client.admin.fulfilment.remove({ id }),
      onSuccess: async () => {
        setConfirming(false)
        toast.success(tr("connections.deleted", { name }))
        await queryClient.invalidateQueries({
          queryKey: orpc.admin.fulfilment.connections.key(),
        })
      },
      onError: (error: Error) => toast.error(errorMessage(error)),
    }
  })

  const sourceName = () =>
    props.source
      ? translateKnown(props.source.name)
      : tr("connections.card.unknownSource")
  const quality = (key: string) => {
    const field = choiceData()?.fields.find((each) => each.key === key)
    return field
      ? (shownValue(field, props.connection.options, key)[0] ?? null)
      : null
  }
  const lines = () =>
    props.connection.landings
      .filter((landing) => landing.from !== "rule")
      .map((landing) => ({
        landing,
        quality: quality(
          landing.from === "anime"
            ? "animeQualityProfileId"
            : "qualityProfileId",
        ),
      }))
  // Its summary names the settings it changes from `options`, which takes
  // update, so rules show only to an account that may change one.
  const ruleSource = () =>
    props.source?.rules && (props.may.edit || props.may.remove)
      ? props.source
      : undefined

  return (
    <article class="bg-foreground/[0.02] rounded-xl border">
      <div class="flex items-start gap-3 py-3 pr-2 pl-4">
        <RowIcon>
          <Icon icon={Cable} />
        </RowIcon>
        <div class="flex min-w-0 flex-1 flex-col gap-1">
          <span class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm leading-5">
            <span class="truncate font-medium">{props.connection.name}</span>
            <span class="text-muted-foreground text-13px shrink-0">
              {sourceName()}
            </span>
            <For each={props.connection.defaultFor}>
              {(kind) => (
                <Badge variant="secondary">
                  {tr(`connections.card.default.${kind}`)}
                </Badge>
              )}
            </For>
          </span>
          <Show when={props.may.test}>
            <span
              role="status"
              class={cn(
                "flex min-w-0 items-start gap-1.5 text-13px leading-5",
                test.isError ? "text-foreground" : "text-muted-foreground",
              )}
            >
              <Switch>
                <Match when={fetching(test)}>
                  <Spinner class="mt-0.5 size-3.5 shrink-0" />
                  {tr("connections.testing")}
                </Match>
                <Match when={test.isError}>
                  <Icon
                    icon={OctagonX}
                    class="text-danger mt-0.5 size-3.5 shrink-0"
                  />
                  <span>
                    {tr("connections.testFailed.detail", {
                      error: errorMessage(test.error),
                    })}
                  </span>
                </Match>
                <Match when={test.isSuccess}>
                  <Icon
                    icon={CircleCheck}
                    class="text-success mt-0.5 size-3.5 shrink-0"
                  />
                  {tr("connections.connected")}
                </Match>
              </Switch>
            </span>
          </Show>
          <Show when={lines().length > 0}>
            <span class="text-13px grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 leading-5">
              <For
                each={lines()}
                keyed={(line) => `${line.landing.kind}-${line.landing.folder}`}
              >
                {(line) => (
                  <LandingLine
                    landing={line().landing}
                    quality={line().quality}
                    byKind={(props.source?.kinds.length ?? 1) > 1}
                  />
                )}
              </For>
            </span>
          </Show>
          <Show when={!props.connection.editable}>
            <span class="text-muted-foreground text-xs leading-5">
              {tr("connections.card.readOnly")}
            </span>
          </Show>
          <Show
            when={
              props.source?.apiKey && props.connection.apiKey.source === null
            }
          >
            <span class="text-warning text-xs leading-5">
              {trRich("connections.key.none", {
                variable: <KeyVariable slug={props.connection.slug} />,
              })}
            </span>
          </Show>
        </div>
        <Show
          when={
            props.may.test ||
            (props.connection.editable && (props.may.edit || props.may.remove))
          }
        >
          <DropdownMenu>
            <DropdownMenuTrigger
              class={rowMenuButton}
              aria-label={tr("connections.actions", {
                name: props.connection.name,
              })}
            >
              <Icon icon={Ellipsis} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" sideOffset={6} class="min-w-48">
              <Show when={props.may.test}>
                <DropdownMenuItem
                  disabled={fetching(test)}
                  onSelect={() => void test.refetch()}
                >
                  <Icon icon={RefreshCw} />
                  {tr("connections.test")}
                </DropdownMenuItem>
              </Show>
              <Show when={props.connection.editable && props.may.edit}>
                <DropdownMenuItem onSelect={() => props.onEdit()}>
                  <Icon icon={Pencil} />
                  {tr("connections.edit")}
                </DropdownMenuItem>
              </Show>
              <Show when={props.connection.editable && props.may.remove}>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  variant="destructive"
                  onSelect={() => setConfirming(true)}
                >
                  <Icon icon={Trash2} />
                  {tr("connections.delete")}
                </DropdownMenuItem>
              </Show>
            </DropdownMenuContent>
          </DropdownMenu>
        </Show>
      </div>

      {/* Its summary names the settings it changes from `options`, which
          takes update, so rules show only to an account that may change
          one. */}
      <Show when={ruleSource()}>
        {(source) => (
          <ConnectionRules
            connection={props.connection}
            source={source()}
            fields={choiceData()?.rule}
            may={{
              create: props.may.add,
              update: props.may.edit,
              remove: props.may.remove,
            }}
          />
        )}
      </Show>

      <ConfirmDialog
        open={confirming()}
        title={tr("connections.delete.title", { name: props.connection.name })}
        description={
          props.connection.defaultFor.length > 0
            ? tr("connections.delete.descriptionDefault")
            : tr("connections.delete.descriptionUnused")
        }
        confirmLabel={tr("connections.delete.confirm")}
        destructive
        pending={remove.isPending}
        onConfirm={() => void remove.mutate()}
        onClose={() => setConfirming(false)}
      />
    </article>
  )
}

/**
 * Where one of a connection's setups lands: named as the form's section,
 * or by kind for a source that takes both, then the library, its folder,
 * and the quality.
 */
function LandingLine(props: {
  landing: FulfilmentLanding
  quality: string | null
  /** The connection takes films and shows, so each line names its kind. */
  byKind: boolean
}) {
  return (
    <>
      <span class="text-muted-foreground">
        {props.byKind && props.landing.from === "default"
          ? tr(`connections.card.kind.${props.landing.kind}`)
          : props.landing.from === "anime"
            ? tr("connections.section.anime")
            : tr("connections.section.defaults")}
      </span>
      <Destination
        library={props.landing.library?.name ?? null}
        hidden={props.landing.hidden}
        rest={[props.landing.folder, props.quality]}
      />
    </>
  )
}

/** For each library, the connections whose settings or rules land in it. */
function LibraryCoverage(props: {
  libraries: Library[] | undefined
  connections: FulfilmentConnection[] | undefined
}) {
  return (
    <Show when={(props.libraries?.length ?? 0) > 0 && props.connections}>
      {(connections) => (
        <SettingsSubsection id="fill" title={tr("connections.libraries.title")}>
          <SettingRows>
            <For each={props.libraries ?? []}>
              {(library) => {
                const filling = () =>
                  connections()
                    .filter((connection) =>
                      connection.landings.some(
                        (landing) => landing.library?.id === library.id,
                      ),
                    )
                    .map((connection) => connection.name)
                return (
                  <div class="flex min-w-0 items-center gap-3 px-4 py-2.5 text-sm">
                    <Icon
                      icon={libraryIcons[library.kind]}
                      class="text-muted-foreground size-4 shrink-0"
                    />
                    <span class="min-w-0 truncate font-medium">
                      {library.name}
                    </span>
                    <span class="text-muted-foreground text-13px ml-auto min-w-0 truncate">
                      {library.metadataProvider === null
                        ? tr("connections.libraries.noProvider")
                        : filling().length
                          ? tr("connections.libraries.filledBy", {
                              connections: lists().format(filling()),
                            })
                          : tr("connections.libraries.unfilled")}
                    </span>
                  </div>
                )
              }}
            </For>
          </SettingRows>
        </SettingsSubsection>
      )}
    </Show>
  )
}

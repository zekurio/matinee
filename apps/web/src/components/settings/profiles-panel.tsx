import type { ViewerProfile } from "@matinee/contracts"
import { useMutation, useQuery, useQueryClient } from "@tanstack/solid-query"
import { Lock, Pencil, Plus, RefreshCw, Trash2 } from "lucide"
import { createSignal, For, Match, Show, Switch } from "solid-js"

import { ProfileAvatar } from "@/components/user-avatar"
import { tr } from "@/i18n"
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
import { Icon } from "@/kit/icon"
import { List, ListItem } from "@/kit/list"
import { Skeleton } from "@/kit/skeleton"
import { toast } from "@/kit/toast"
import { client, errorMessage, orpc } from "@/lib/rpc"
import { viewingProfilesOptions } from "@/lib/viewing-profiles"

import { type ProfileApi, ProfileDialog } from "./profile-dialog"
import { limitsSummary } from "./profile-limits"
import {
  SettingNote,
  SettingsSections,
  SettingsSubsection,
} from "./settings-panel"

/*
 * Viewing profiles, one per person on the account. The owner adds,
 * changes, and removes them here, on a full sign-in as the primary
 * profile; the settings show the section only then.
 */

export function ProfilesPanel() {
  const queryClient = useQueryClient()
  const list = useQuery(() => viewingProfilesOptions())
  const api: ProfileApi = {
    create: (input) => client.account.profiles.create(input),
    update: (input) => client.account.profiles.update(input),
    setPin: (id, pin) => client.account.profiles.setPin({ id, pin }),
    clearPin: (id) => client.account.profiles.clearPin({ id }),
    uploadAvatar: (id, file) =>
      client.account.profiles.avatar.upload({ id, file }),
    removeAvatar: (id) => client.account.profiles.avatar.remove({ id }),
    // The shell shows the active profile's name and picture.
    saved: async () => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: orpc.account.profiles.key(),
        }),
        queryClient.invalidateQueries({
          queryKey: orpc.auth.session.key(),
        }),
      ])
    },
  }

  return (
    <SettingsSections>
      <Switch>
        <Match when={list.isPending}>
          <Skeleton class="h-32 rounded-xl" />
        </Match>
        <Match when={list.isError}>
          <div class="flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3">
            <p class="text-muted-foreground text-sm">
              {tr("profiles.loadFailed", { reason: errorMessage(list.error) })}
            </p>
            <Button variant="outline" onClick={() => void list.refetch()}>
              <Icon icon={RefreshCw} />
              {tr("profiles.retry")}
            </Button>
          </div>
        </Match>
        <Match when={list.data}>
          {(data) => (
            <ProfilesSection
              profiles={data().profiles}
              activeId={data().activeProfileId}
              maxProfiles={data().maxProfiles}
              canManage={data().canManage}
              api={api}
              remove={(id) => client.account.profiles.remove({ id })}
            />
          )}
        </Match>
      </Switch>
    </SettingsSections>
  )
}

/**
 * The profiles of one account, with adding, editing, and removing them:
 * the account's own, or another account's for an admin.
 */
export function ProfilesSection(props: {
  profiles: readonly ViewerProfile[]
  /** The profile this tab acts as, marked in the list. */
  activeId?: string
  /** How many the account may add besides the primary one. */
  maxProfiles: number | null
  canManage: boolean
  api: ProfileApi
  remove: (id: string) => Promise<void>
}) {
  const libraries = useQuery(() => orpc.libraries.list.queryOptions())
  const librariesData = () => (libraries.isSuccess ? libraries.data : undefined)
  const [editing, setEditing] = createSignal<ViewerProfile | undefined>()
  const [open, setOpen] = createSignal(false)
  const [removing, setRemoving] = createSignal<ViewerProfile | null>(null)
  const [confirming, setConfirming] = createSignal(false)

  const extra = () => props.profiles.filter((p) => !p.isPrimary).length
  const primaryHasPin = () =>
    props.profiles.find((profile) => profile.isPrimary)?.hasPin ?? false
  const mayAdd = () =>
    props.canManage &&
    (props.maxProfiles === null || extra() < props.maxProfiles)

  const remove = useMutation(() => ({
    mutationFn: (profile: ViewerProfile) => props.remove(profile.id),
    onSuccess: async (_, profile) => {
      toast.success(tr("profiles.removed", { name: profile.name }))
      await props.api.saved()
    },
    onError: (error) =>
      toast.error(tr("profiles.removeFailed"), {
        description: errorMessage(error),
      }),
  }))

  const edit = (profile?: ViewerProfile) => {
    setEditing(profile)
    setOpen(true)
  }

  return (
    <SettingsSubsection
      id="profiles"
      title={tr("profiles.title")}
      action={
        <Show when={mayAdd()}>
          <Button variant="outline" onClick={() => edit()}>
            <Icon icon={Plus} />
            {tr("profiles.add")}
          </Button>
        </Show>
      }
    >
      <Show when={props.maxProfiles !== null && props.maxProfiles}>
        {(max) => (
          <SettingNote>
            {tr("profiles.used", { used: extra(), max: max() })}
          </SettingNote>
        )}
      </Show>
      <Show when={props.maxProfiles === 0}>
        <SettingNote>{tr("profiles.noneAllowed")}</SettingNote>
      </Show>
      <List>
        <For each={props.profiles} keyed={(profile) => profile.id}>
          {(profile) => (
            <ProfileRow
              profile={profile()}
              active={profile().id === props.activeId}
              summary={limitsSummary(profile().limits, librariesData())}
              canManage={props.canManage}
              onEdit={() => edit(profile())}
              onRemove={() => {
                setRemoving(profile())
                setConfirming(true)
              }}
            />
          )}
        </For>
      </List>

      <ProfileDialog
        profile={editing()}
        open={open()}
        api={props.api}
        primaryHasPin={primaryHasPin()}
        onOpenChange={setOpen}
      />

      <AlertDialog open={confirming()} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {tr("profiles.removeTitle", { name: removing()?.name ?? "" })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {tr("profiles.removeDescription")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("account.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                const profile = removing()
                if (profile) remove.mutate(profile)
                setConfirming(false)
              }}
            >
              {tr("profiles.remove")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsSubsection>
  )
}

function ProfileRow(props: {
  profile: ViewerProfile
  active: boolean
  summary: string | null
  canManage: boolean
  onEdit: () => void
  onRemove: () => void
}) {
  const details = () =>
    props.profile.isPrimary
      ? tr("profiles.row.primary")
      : (props.summary ?? tr("profiles.row.follows"))
  return (
    <ListItem class="gap-3 py-2.5 pr-2">
      <ProfileAvatar profile={props.profile} class="size-9 text-sm" />
      <div class="min-w-0 flex-1">
        <div class="flex min-w-0 flex-wrap items-center gap-1.5">
          <p class="truncate text-sm leading-5 font-medium">
            {props.profile.name}
          </p>
          <Show when={props.profile.isPrimary}>
            <Badge variant="outline">{tr("profiles.kind.primary")}</Badge>
          </Show>
          <Show when={props.active}>
            <Badge variant="secondary">{tr("profiles.row.active")}</Badge>
          </Show>
          <Show when={props.profile.hasPin}>
            <Icon
              icon={Lock}
              aria-label={tr("profiles.row.pin")}
              class="text-muted-foreground size-3.5 shrink-0"
            />
          </Show>
        </div>
        <p class="text-muted-foreground text-13px truncate leading-5">
          {details()}
        </p>
      </div>
      <Show when={props.canManage}>
        <Button
          variant="ghost"
          size="icon"
          class="text-muted-foreground hover:text-foreground shrink-0"
          aria-label={tr("profiles.edit", { name: props.profile.name })}
          onClick={() => props.onEdit()}
        >
          <Icon icon={Pencil} />
        </Button>
        <Show when={!props.profile.isPrimary}>
          <Button
            variant="ghost"
            size="icon"
            class="text-muted-foreground hover:text-destructive shrink-0"
            aria-label={tr("profiles.removeNamed", {
              name: props.profile.name,
            })}
            onClick={() => props.onRemove()}
          >
            <Icon icon={Trash2} />
          </Button>
        </Show>
      </Show>
    </ListItem>
  )
}

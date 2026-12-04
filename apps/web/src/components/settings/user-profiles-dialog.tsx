import type { AdminUser } from "@matinee/contracts"
import { useQuery, useQueryClient } from "@tanstack/solid-query"
import { RefreshCw } from "lucide"
import { Match, Show, Switch } from "solid-js"

import { tr } from "@/i18n"
import { Button } from "@/kit/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/kit/dialog"
import { Icon } from "@/kit/icon"
import { Skeleton } from "@/kit/skeleton"
import { client, errorMessage, orpc } from "@/lib/rpc"

import type { ProfileApi } from "./profile-dialog"
import { ProfilesSection } from "./profiles-panel"

/**
 * Another account's viewing profiles, for an admin who sets them up for
 * someone or clears a PIN they forgot. An admin can't set a PIN or a
 * picture for them; that stays with the account.
 */
export function UserProfilesDialog(props: {
  user: AdminUser | null
  open: boolean
  mayUpdate: boolean
  onOpenChange: (open: boolean) => void
}) {
  return (
    <Dialog open={props.open} onOpenChange={(open) => props.onOpenChange(open)}>
      <DialogContent class="max-h-[calc(100dvh-2rem)] gap-5 overflow-y-auto p-6 sm:max-w-2xl">
        <Show when={props.user} keyed>
          {(user) => <UserProfiles user={user} mayUpdate={props.mayUpdate} />}
        </Show>
      </DialogContent>
    </Dialog>
  )
}

function UserProfiles(props: { user: AdminUser; mayUpdate: boolean }) {
  const queryClient = useQueryClient()
  const userId = () => props.user.id
  const name = () => props.user.displayName ?? props.user.username
  const list = useQuery(() =>
    orpc.admin.users.profiles.list.queryOptions({ input: { id: userId() } }),
  )
  const api: ProfileApi = {
    create: (input) =>
      client.admin.users.profiles.create({ ...input, userId: userId() }),
    update: (input) =>
      client.admin.users.profiles.update({ ...input, userId: userId() }),
    clearPin: (id) =>
      client.admin.users.profiles.clearPin({ id, userId: userId() }),
    saved: () =>
      queryClient.invalidateQueries({
        queryKey: orpc.admin.users.profiles.key(),
      }),
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {tr("profiles.admin.title", { name: name() })}
        </DialogTitle>
        <DialogDescription>
          {tr("profiles.admin.description")}
        </DialogDescription>
      </DialogHeader>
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
          {(profiles) => (
            <ProfilesSection
              profiles={profiles()}
              maxProfiles={props.user.access.effective.maxProfiles}
              canManage={props.mayUpdate}
              api={api}
              remove={(id) =>
                client.admin.users.profiles.remove({ id, userId: userId() })
              }
            />
          )}
        </Match>
      </Switch>
    </>
  )
}

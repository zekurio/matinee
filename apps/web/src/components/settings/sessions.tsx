import type { Session } from "@matinee/contracts"
import { useMutation, useQuery, useQueryClient } from "@tanstack/solid-query"
import { LogOut } from "lucide"
import { createSignal, For, Match, Show, Switch } from "solid-js"

import { ConfirmDialog } from "@/components/confirm-dialog"
import { PlatformIcon } from "@/components/device-card"
import { tr } from "@/i18n"
import { Badge } from "@/kit/badge"
import { Button } from "@/kit/button"
import { Icon } from "@/kit/icon"
import { List, ListItem } from "@/kit/list"
import { Skeleton } from "@/kit/skeleton"
import { toast } from "@/kit/toast"
import { platformLabel, sessionLabel } from "@/lib/devices"
import { createDialogState } from "@/lib/dialog-state"
import { formatDate, formatRelative } from "@/lib/format"
import { client, errorMessage, orpc } from "@/lib/rpc"

import { LinkDeviceButton } from "./link-device"
import { RowIcon, SettingsSubsection } from "./settings-panel"

// A device signed in by its code gets its session on its next poll, up to
// the server's five seconds after the approval.
const DEVICE_POLL_MS = 6000

/**
 * Browsers and apps signed in to the account, signing them out, and
 * signing in a new one by its code.
 */
export function Sessions() {
  const queryClient = useQueryClient()
  const sessions = useQuery(() => orpc.account.sessions.list.queryOptions())
  const revokeDialog = createDialogState<Session | null>(null)
  const [revokingOthers, setRevokingOthers] = createSignal(false)
  const refresh = () =>
    queryClient.invalidateQueries({
      queryKey: orpc.account.sessions.list.key(),
    })

  const revoke = useMutation(() => ({
    mutationFn: (session: Session) =>
      client.account.sessions.revoke({ id: session.id }),
    onSuccess: (_, session) =>
      toast.success(
        tr("account.sessions.signedOut", { session: sessionLabel(session) }),
      ),
    onError: (error) =>
      toast.error(tr("account.sessions.signOutFailed"), {
        description: errorMessage(error),
      }),
    onSettled: refresh,
  }))
  const revokeOthers = useMutation(() => ({
    mutationFn: () => client.account.sessions.revokeOthers(),
    onSuccess: ({ revoked }) =>
      toast.success(tr("account.sessions.signedOutCount", { count: revoked })),
    onError: (error) =>
      toast.error(tr("account.sessions.signOutOthersFailed"), {
        description: errorMessage(error),
      }),
    onSettled: refresh,
  }))

  const others = () =>
    sessions.data?.some((session) => !session.current) ?? false

  return (
    <SettingsSubsection
      id="sessions"
      title={tr("account.sessions.title")}
      action={
        <div class="flex flex-col gap-2 @lg:flex-row">
          <LinkDeviceButton
            onClosed={() => {
              void refresh()
              setTimeout(() => void refresh(), DEVICE_POLL_MS)
            }}
          />
          <Show when={others()}>
            <Button
              variant="outline"
              disabled={revokeOthers.isPending}
              onClick={() => setRevokingOthers(true)}
            >
              <Icon icon={LogOut} />
              {tr("account.sessions.signOutOthers")}
            </Button>
          </Show>
        </div>
      }
    >
      <Switch>
        <Match when={sessions.isPending}>
          <Skeleton class="h-16 rounded-xl" />
        </Match>
        <Match when={sessions.isError}>
          <p class="text-muted-foreground text-sm">
            {tr("account.sessions.loadFailed", {
              reason: errorMessage(sessions.error),
            })}
          </p>
        </Match>
        <Match when={sessions.data}>
          {(list) => (
            <List>
              <For each={list()} keyed={(session) => session.id}>
                {(session) => (
                  <SessionRow
                    session={session()}
                    onSignOut={() => revokeDialog.show(session())}
                  />
                )}
              </For>
            </List>
          )}
        </Match>
      </Switch>

      <SignOutDialog
        open={revokeDialog.open()}
        onOpenChange={revokeDialog.setOpen}
        title={(() => {
          const revoking = revokeDialog.value()
          return revoking
            ? tr("account.sessions.signOutTitle", {
                session: sessionLabel(revoking),
              })
            : tr("account.sessions.signOutTitleUnnamed")
        })()}
        description={tr("account.sessions.signOutDescription")}
        confirmLabel={tr("account.sessions.signOut")}
        onConfirm={() => {
          const revoking = revokeDialog.value()
          if (revoking) revoke.mutate(revoking)
          revokeDialog.close()
        }}
      />

      <SignOutDialog
        open={revokingOthers()}
        onOpenChange={setRevokingOthers}
        title={tr("account.sessions.signOutOthersTitle")}
        description={tr("account.sessions.signOutOthersDescription")}
        confirmLabel={tr("account.sessions.signOutOthersConfirm")}
        onConfirm={() => {
          revokeOthers.mutate()
          setRevokingOthers(false)
        }}
      />
    </SettingsSubsection>
  )
}

/** Asks before signing a session, or the others, out. */
function SignOutDialog(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description: string
  confirmLabel: string
  onConfirm: () => void
}) {
  return (
    <ConfirmDialog
      open={props.open}
      title={props.title}
      description={props.description}
      confirmLabel={props.confirmLabel}
      cancelLabel={tr("account.cancel")}
      destructive
      onConfirm={() => {
        props.onConfirm()
        props.onOpenChange(false)
      }}
      onClose={() => props.onOpenChange(false)}
    />
  )
}

function SessionRow(props: { session: Session; onSignOut: () => void }) {
  const label = () => sessionLabel(props.session)
  const details = () =>
    [
      // A named device still says what it is.
      props.session.platform && props.session.deviceName
        ? tr("account.device.app", {
            platform: platformLabel(props.session.platform),
          })
        : null,
      props.session.pinnedProfileName === null
        ? null
        : tr("account.sessions.pinned", {
            name: props.session.pinnedProfileName,
          }),
      lastActive(props.session),
      tr("account.sessions.signedIn", {
        date: formatDate(props.session.createdAt),
      }),
    ]
      .filter(Boolean)
      .join(" · ")

  return (
    <ListItem class="pr-2">
      <RowIcon>
        <PlatformIcon platform={props.session.platform} />
      </RowIcon>
      <div class="min-w-0 flex-1">
        <div class="flex min-w-0 items-center gap-2">
          <p class="truncate text-sm leading-5 font-medium">{label()}</p>
          <Show when={props.session.current}>
            <Badge variant="secondary">
              {tr("account.sessions.thisDevice")}
            </Badge>
          </Show>
          <Show when={props.session.scope === "device"}>
            <Badge
              variant="outline"
              title={tr("account.sessions.playbackOnlyHint")}
            >
              {tr("account.sessions.playbackOnly")}
            </Badge>
          </Show>
        </div>
        <p class="text-muted-foreground text-13px truncate leading-5">
          {details()}
        </p>
      </div>
      <Show when={!props.session.current}>
        <Button
          variant="ghost"
          size="icon"
          class="text-muted-foreground hover:text-destructive shrink-0"
          aria-label={tr("account.sessions.signOutNamed", { session: label() })}
          onClick={() => props.onSignOut()}
        >
          <Icon icon={LogOut} />
        </Button>
      </Show>
    </ListItem>
  )
}

/** The server decides how recent the session was; this only words it. */
function lastActive(session: Session): string {
  switch (session.presence) {
    case "now":
      return tr("account.sessions.activeNow")
    case "recent":
      return tr("account.sessions.activeLastHour")
    case "since":
    case "signedOut":
      return tr("account.sessions.active", {
        time: formatRelative(session.lastSeenAt),
      })
  }
}

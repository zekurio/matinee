import {
  AUTH_ERROR_QUERY_KEY,
  DisplayName,
  oidcStartPath,
  type User,
} from "@matinee/contracts"
import { cn } from "@matinee/ui/lib/utils"
import { useMutation, useQuery, useQueryClient } from "@tanstack/solid-query"
import { useNavigate, useSearch } from "@tanstack/solid-router"
import { ImageUp, Link as LinkIcon, Pencil, Trash2, UserRound } from "lucide"
import { createEffect, Match, onSettled, Show, Switch } from "solid-js"

import { UserAvatar } from "@/components/user-avatar"
import { knownMessage, tr } from "@/i18n"
import { Button, buttonVariants } from "@/kit/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/kit/dropdown-menu"
import { Icon } from "@/kit/icon"
import { Input } from "@/kit/input"
import { Label } from "@/kit/label"
import { List, ListItem } from "@/kit/list"
import { Skeleton } from "@/kit/skeleton"
import { Spinner } from "@/kit/spinner"
import { toast } from "@/kit/toast"
import { prepareAvatar } from "@/lib/avatar"
import { createForm } from "@/lib/form"
import { formatDate } from "@/lib/format"
import { can } from "@/lib/permissions"
import { client, errorMessage, orpc } from "@/lib/rpc"
import { actsForAccount } from "@/lib/viewing-profiles"

import { PasskeysSection } from "./account-passkeys"
import { PasswordSection } from "./account-password"
import { ApiTokensSection } from "./api-tokens"
import { SharingRows } from "./profile-sharing"
import { Sessions } from "./sessions"
import { RowIcon, SettingsSections, SettingsSubsection } from "./settings-panel"
import { WatchHistoryPortabilitySection } from "./watch-history-portability"

/** Where an OIDC link round trip lands, success or failure. */
const LINK_RETURN = "/settings/account"

export function AccountPanel() {
  const search = useSearch({ from: "/_authed/_shell" })
  const config = useQuery(() => orpc.auth.config.queryOptions())
  const session = useQuery(() => orpc.auth.session.queryOptions())
  const saved = useProfileSaved()
  const oidc = () => config.data?.oidc ?? null
  // How the account signs in is the whole account's to change: a device
  // sign-in or another profile sees only its own parts.
  const wholeAccount = () => {
    const user = session.data?.user
    return user ? actsForAccount(user) : false
  }
  useLinkErrorToast(() => search()[AUTH_ERROR_QUERY_KEY])

  return (
    <SettingsSections>
      <Show when={session.data?.user}>
        {(user) => (
          <>
            {/* Profile and sharing both save with `account.update`, as the
                app shows them only with it. */}
            <Show when={can(user(), "account.update")}>
              <Profile
                user={user()}
                providerName={oidc()?.displayName ?? null}
              />
            </Show>
            <Show
              when={
                can(user(), "account.update") &&
                ((config.data?.passwords ?? false) || user().hasPassword)
              }
            >
              <PasswordSection
                user={user()}
                passwordsEnabled={config.data?.passwords ?? false}
                passkeysEnabled={config.data?.passkeys ?? false}
                oidcEnabled={oidc() !== null}
                onSaved={saved}
              />
            </Show>
          </>
        )}
      </Show>
      <Show when={wholeAccount() && config.data?.passkeys}>
        <PasskeysSection
          oidcEnabled={oidc() !== null}
          hasActivePassword={
            (config.data?.passwords ?? false) &&
            (session.data?.user?.hasPassword ?? false)
          }
        />
      </Show>
      <Show when={wholeAccount()}>
        <Show when={oidc()}>
          {(provider) => <LinkedAccount displayName={provider().displayName} />}
        </Show>
        <Sessions />
        <ApiTokensSection />
      </Show>
      <Show when={session.data?.user}>
        {(user) => (
          <WatchHistoryPortabilitySection
            canExport={can(user(), "watchState.read")}
            canImport={can(user(), "watchState.update")}
          />
        )}
      </Show>
    </SettingsSections>
  )
}

/**
 * Toasts the error an OIDC link round trip brought back in the URL, then
 * drops it from the URL so a reload or a back step doesn't show it again.
 */
function useLinkErrorToast(error: () => string | undefined) {
  const navigate = useNavigate()
  createEffect(error, (message) => {
    if (message === undefined) return
    // The URL can carry any text, so only a message the catalog knows is
    // shown as it is.
    toast.error(knownMessage(message) ?? tr("auth.signIn.failed"), {
      id: "auth-error",
    })
    // The router reads its match store when building the next location.
    queueMicrotask(() => {
      void navigate({
        to: ".",
        search: (prev) => ({ ...prev, [AUTH_ERROR_QUERY_KEY]: undefined }),
        replace: true,
      })
    })
  })
}

/** Store the user a profile change returned, wherever the app shows it. */
function useProfileSaved() {
  const queryClient = useQueryClient()
  return async (user: User) => {
    queryClient.setQueryData(orpc.auth.session.queryKey(), { user })
    await queryClient.invalidateQueries({ queryKey: orpc.admin.users.key() })
  }
}

function Profile(props: {
  user: User
  /** The single sign-on provider while it's on. */
  providerName: string | null
}) {
  return (
    <SettingsSubsection id="profile" title={tr("account.profile.title")}>
      <div class="flex items-center gap-4">
        <AvatarPicker user={props.user} providerName={props.providerName} />
        <DisplayNameField user={props.user} />
      </div>
      <SharingRows sharing={props.user.sharing} />
    </SettingsSubsection>
  )
}

type AvatarChange =
  | { kind: "upload"; file: File }
  | { kind: "provider" | "remove" }

/**
 * The picture itself is the control. With a picture or a provider one to
 * pick, clicking opens a menu; otherwise it opens the file picker.
 */
function AvatarPicker(props: { user: User; providerName: string | null }) {
  const saved = useProfileSaved()
  let fileInput: HTMLInputElement | undefined
  const linked = useQuery(() => ({
    ...orpc.account.oidc.get.queryOptions(),
    enabled: props.providerName !== null,
  }))
  const followsProvider = () =>
    props.user.avatarSource === "provider" && props.user.avatarUrl !== null
  const canUseProvider = () =>
    props.providerName !== null &&
    !followsProvider() &&
    (linked.data?.hasPicture ?? false)

  const change = useMutation(() => ({
    mutationFn: async (action: AvatarChange) => {
      if (action.kind === "upload") {
        const file = await prepareAvatar(action.file)
        return client.account.avatar.upload({ file })
      }
      return action.kind === "provider"
        ? client.account.avatar.useProvider()
        : client.account.avatar.remove()
    },
    onSuccess: (updated) => saved(updated),
    onError: (error) =>
      toast.error(tr("account.picture.changeFailed"), {
        description: errorMessage(error),
      }),
  }))

  const pickFile = () => fileInput?.click()
  const surface =
    "group focus-visible:ring-ring focus-visible:ring-offset-background relative size-16 shrink-0 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:cursor-default"
  const face = () => (
    <>
      <UserAvatar user={props.user} class="size-full text-2xl" />
      <span
        class={cn(
          "absolute inset-0 grid place-items-center rounded-full bg-black/50 text-white transition-opacity [&_svg]:size-4",
          change.isPending
            ? "opacity-100"
            : "opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100",
        )}
      >
        <Show when={change.isPending} fallback={<Icon icon={Pencil} />}>
          <Spinner />
        </Show>
      </span>
    </>
  )

  return (
    <>
      <Show
        when={props.user.avatarUrl || canUseProvider()}
        fallback={
          <button
            type="button"
            aria-label={tr("account.picture.upload")}
            disabled={change.isPending}
            onClick={pickFile}
            class={surface}
          >
            {face()}
          </button>
        }
      >
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label={tr("account.picture.change")}
            disabled={change.isPending}
            class={surface}
          >
            {face()}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" class="min-w-48">
            <DropdownMenuItem onSelect={pickFile}>
              <Icon icon={ImageUp} />
              {tr("account.picture.upload")}
            </DropdownMenuItem>
            <Show when={canUseProvider()}>
              <DropdownMenuItem
                onSelect={() => change.mutate({ kind: "provider" })}
              >
                <Icon icon={UserRound} />
                {tr("account.picture.useProvider", {
                  provider: props.providerName ?? "",
                })}
              </DropdownMenuItem>
            </Show>
            <Show when={props.user.avatarUrl}>
              <DropdownMenuItem
                variant="destructive"
                onSelect={() => change.mutate({ kind: "remove" })}
              >
                <Icon icon={Trash2} />
                {tr("account.picture.remove")}
              </DropdownMenuItem>
            </Show>
          </DropdownMenuContent>
        </DropdownMenu>
      </Show>
      <input
        ref={(el) => (fileInput = el)}
        type="file"
        accept="image/*"
        hidden
        onChange={(event) => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ""
          if (file) change.mutate({ kind: "upload", file })
        }}
      />
    </>
  )
}

/** Saves on Enter or when focus leaves; Escape puts the saved name back. */
function DisplayNameField(props: { user: User }) {
  const saved = useProfileSaved()
  const current = () => props.user.displayName ?? ""
  const form = createForm({
    defaultValues: { displayName: "" },
    checks: { displayName: DisplayName },
    onSubmit: async (values) => {
      const displayName = DisplayName.parse(values.displayName)
      if (displayName === current()) return
      try {
        const updated = await client.account.profile.update({ displayName })
        await saved(updated)
        form.reset({ displayName: updated.displayName ?? "" })
      } catch (cause) {
        // The failure gets a toast, and the field goes back to the saved name.
        toast.error(
          tr("account.displayName.saveFailed", { reason: errorMessage(cause) }),
        )
        form.reset()
      }
    },
  })
  // Starts from the saved name; a save resets the form to the new one.
  onSettled(() => {
    form.reset({ displayName: current() })
  })
  const commit = () => {
    if (form.submitting()) return
    // Still the saved name: nothing to send.
    if (form.values().displayName === current()) form.reset()
    else void form.submit()
  }
  const message = () => form.message("displayName")

  return (
    <div class="flex min-w-0 flex-1 flex-col gap-1.5">
      <Label for="profile-display-name">
        {tr("account.displayName.label")}
      </Label>
      <Input
        id="profile-display-name"
        placeholder={props.user.username}
        maxlength={64}
        autocomplete="nickname"
        value={form.values().displayName}
        aria-invalid={message() ? "true" : undefined}
        aria-describedby={message() ? "profile-display-name-error" : undefined}
        onValueChange={(value) => {
          form.set("displayName", value)
          form.blur("displayName")
        }}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") commit()
          if (
            event.key === "Escape" &&
            form.values().displayName !== current()
          ) {
            event.stopPropagation()
            form.reset()
          }
        }}
      />
      <Show when={message()}>
        <p
          id="profile-display-name-error"
          role="alert"
          class="text-destructive text-xs"
        >
          {message()}
        </p>
      </Show>
    </div>
  )
}

function LinkedAccount(props: { displayName: string }) {
  const queryClient = useQueryClient()
  const linked = useQuery(() => orpc.account.oidc.get.queryOptions())
  const unlink = useMutation(() => ({
    mutationFn: () => client.account.oidc.unlink(),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: orpc.account.key() })
      toast.success(
        tr("account.oidc.unlinked", { provider: props.displayName }),
      )
    },
    onError: (error) =>
      toast.error(
        tr("account.oidc.unlinkFailed", { provider: props.displayName }),
        { description: errorMessage(error) },
      ),
  }))

  return (
    <SettingsSubsection
      id="single-sign-on"
      title={props.displayName}
      action={
        // One account per user: linking another means unlinking this one,
        // unless it can't sign in anyway, and then linking replaces it.
        <Show when={linked.isSuccess && !linked.data?.signsIn}>
          <a
            href={oidcStartPath("link", LINK_RETURN)}
            class={buttonVariants({ variant: "outline" })}
          >
            <Icon icon={LinkIcon} />
            {tr("account.oidc.link", { provider: props.displayName })}
          </a>
        </Show>
      }
    >
      <Switch
        fallback={
          <p class="text-muted-foreground text-sm">
            {tr("account.oidc.none", { provider: props.displayName })}
          </p>
        }
      >
        <Match when={linked.isPending}>
          <Skeleton class="h-16 rounded-xl" />
        </Match>
        <Match when={linked.data}>
          {(account) => (
            <List>
              <ListItem class="pr-2">
                <RowIcon>
                  <Icon icon={LinkIcon} />
                </RowIcon>
                <div class="min-w-0 flex-1">
                  <p class="truncate text-sm font-medium">
                    {account().label ?? props.displayName}
                  </p>
                  <p class="text-muted-foreground text-13px">
                    {account().signsIn
                      ? tr("account.oidc.linked", {
                          date: formatDate(account().createdAt),
                        })
                      : tr("account.oidc.stale", {
                          provider: props.displayName,
                        })}
                  </p>
                </div>
                <Button
                  variant="ghost"
                  class="shrink-0"
                  disabled={unlink.isPending}
                  onClick={() => unlink.mutate()}
                >
                  {tr("account.oidc.unlink")}
                </Button>
              </ListItem>
            </List>
          )}
        </Match>
      </Switch>
    </SettingsSubsection>
  )
}

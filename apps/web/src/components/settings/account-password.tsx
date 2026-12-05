import { Password, PasswordAttempt, type User } from "@matinee/contracts"
import { useMutation, useQuery, useQueryClient } from "@tanstack/solid-query"
import { Lock, Trash2 } from "lucide"
import { createSignal, Show } from "solid-js"

import { ConfirmDialog } from "@/components/confirm-dialog"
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
import { List, ListItem } from "@/kit/list"
import { toast } from "@/kit/toast"
import { createForm } from "@/lib/form"
import { SubmitButton, TextField } from "@/lib/form-fields"
import { can } from "@/lib/permissions"
import { client, errorMessage, orpc } from "@/lib/rpc"

import { RowIcon, SettingsSubsection } from "./settings-panel"

export function PasswordSection(props: {
  user: User
  passwordsEnabled: boolean
  passkeysEnabled: boolean
  oidcEnabled: boolean
  onSaved: (user: User) => Promise<void>
}) {
  const queryClient = useQueryClient()
  const [dialogOpen, setDialogOpen] = createSignal(false)
  const [removeOpen, setRemoveOpen] = createSignal(false)

  const passkeys = useQuery(() => ({
    ...orpc.account.passkeys.list.queryOptions(),
    enabled: props.passkeysEnabled && can(props.user, "passkey.read"),
  }))
  const linked = useQuery(() => ({
    ...orpc.account.oidc.get.queryOptions(),
    enabled: props.oidcEnabled && can(props.user, "oidcAccount.read"),
  }))

  const otherMethods = () =>
    (props.passkeysEnabled ? (passkeys.data?.length ?? 0) : 0) +
    (props.oidcEnabled && linked.data?.signsIn ? 1 : 0)
  const canRemove = () =>
    props.user.hasPassword && (!props.passwordsEnabled || otherMethods() > 0)

  const setPassword = useMutation(() => ({
    mutationFn: (input: { currentPassword?: string; newPassword: string }) =>
      client.account.password.set(input),
    onSuccess: async (updated) => {
      await props.onSaved(updated)
      await queryClient.invalidateQueries({
        queryKey: orpc.account.sessions.key(),
      })
      setDialogOpen(false)
      form.reset()
      toast.success(
        props.user.hasPassword
          ? tr("account.password.changed")
          : tr("account.password.saved"),
      )
    },
    onError: (error) =>
      toast.error(tr("account.password.saveFailed"), {
        description: errorMessage(error),
      }),
  }))

  const removePassword = useMutation(() => ({
    mutationFn: () => client.account.password.remove(),
    onSuccess: async (updated) => {
      await props.onSaved(updated)
      setRemoveOpen(false)
      toast.success(tr("account.password.removed"))
    },
    onError: (error) =>
      toast.error(tr("account.password.removeFailed"), {
        description: errorMessage(error),
      }),
  }))

  const form = createForm({
    defaultValues: {
      currentPassword: "",
      newPassword: "",
      confirmPassword: "",
    },
    checks: {
      currentPassword: (value) =>
        props.user.hasPassword
          ? PasswordAttempt.safeParse(value).error?.issues[0]?.message
          : undefined,
      newPassword: Password,
      confirmPassword: (value, values) =>
        value !== values.newPassword ? tr("auth.password.mismatch") : undefined,
    },
    onSubmit: async (values) => {
      await setPassword
        .mutate({
          currentPassword: props.user.hasPassword
            ? PasswordAttempt.parse(values.currentPassword)
            : undefined,
          newPassword: Password.parse(values.newPassword),
        })
        .catch(() => undefined)
    },
  })

  return (
    <SettingsSubsection
      id="password"
      title={tr("account.password.title")}
      action={
        <Show when={props.passwordsEnabled}>
          <Button
            variant="outline"
            onClick={() => {
              form.reset()
              setDialogOpen(true)
            }}
          >
            <Icon icon={Lock} />
            {props.user.hasPassword
              ? tr("account.password.change")
              : tr("account.password.set")}
          </Button>
        </Show>
      }
    >
      <Show
        when={props.user.hasPassword}
        fallback={
          <p class="text-muted-foreground text-sm">
            {tr("account.password.none")}
          </p>
        }
      >
        <List>
          <ListItem class="pr-2">
            <RowIcon>
              <Icon icon={Lock} />
            </RowIcon>
            <div class="min-w-0 flex-1">
              <p class="truncate text-sm leading-5 font-medium">
                {tr("account.password.configured")}
              </p>
              <p class="text-muted-foreground text-13px truncate leading-5">
                {props.passwordsEnabled
                  ? tr("account.password.configuredHint")
                  : tr("account.password.disabledHint")}
              </p>
            </div>
            <Show when={canRemove()}>
              <Button
                variant="ghost"
                size="icon"
                class="text-muted-foreground hover:text-destructive shrink-0"
                aria-label={tr("account.password.remove")}
                onClick={() => setRemoveOpen(true)}
              >
                <Icon icon={Trash2} />
              </Button>
            </Show>
          </ListItem>
        </List>
      </Show>

      <Dialog open={dialogOpen()} onOpenChange={(next) => setDialogOpen(next)}>
        <DialogContent showCloseButton={false} class="gap-5 p-6 sm:max-w-md">
          <form
            class="contents"
            onSubmit={(event) => {
              event.preventDefault()
              void form.submit()
            }}
          >
            <DialogHeader>
              <DialogTitle>
                {props.user.hasPassword
                  ? tr("account.password.changeTitle")
                  : tr("account.password.setTitle")}
              </DialogTitle>
              <DialogDescription>
                {props.user.hasPassword
                  ? tr("account.password.changeDescription")
                  : tr("account.password.setDescription")}
              </DialogDescription>
            </DialogHeader>
            <div class="flex flex-col gap-3">
              <Show when={props.user.hasPassword}>
                <TextField
                  form={form}
                  name="currentPassword"
                  type="password"
                  label={tr("account.password.current")}
                  autocomplete="current-password"
                  revealEmptyOnBlur={false}
                />
              </Show>
              <TextField
                form={form}
                name="newPassword"
                type="password"
                label={tr("account.password.new")}
                description={tr("auth.passwordHint")}
                autocomplete="new-password"
                revealEmptyOnBlur={false}
              />
              <TextField
                form={form}
                name="confirmPassword"
                type="password"
                label={tr("auth.confirmPassword")}
                autocomplete="new-password"
                revealEmptyOnBlur={false}
              />
            </div>
            <DialogFooter showCancelButton class="-mx-6 -mb-6 px-6 py-4">
              <SubmitButton form={form} pending={setPassword.isPending}>
                {props.user.hasPassword
                  ? tr("account.password.change")
                  : tr("account.password.set")}
              </SubmitButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={removeOpen()}
        title={tr("account.password.removeTitle")}
        description={tr("account.password.removeDescription")}
        confirmLabel={tr("account.password.remove")}
        cancelLabel={tr("account.cancel")}
        destructive
        pending={removePassword.isPending}
        onConfirm={() => removePassword.mutate()}
        onClose={() => setRemoveOpen(false)}
      />
    </SettingsSubsection>
  )
}

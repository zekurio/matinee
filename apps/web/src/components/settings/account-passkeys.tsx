import { type Passkey, PasskeyName } from "@matinee/contracts"
import { useMutation, useQuery, useQueryClient } from "@tanstack/solid-query"
import { KeyRound, Plus, Trash2 } from "lucide"
import { createSignal, For, Match, Show, Switch } from "solid-js"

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
import { Skeleton } from "@/kit/skeleton"
import { toast } from "@/kit/toast"
import { createDialogState } from "@/lib/dialog-state"
import { createForm } from "@/lib/form"
import { SubmitButton, TextField } from "@/lib/form-fields"
import { formatDate, formatRelative } from "@/lib/format"
import { addPasskey } from "@/lib/passkey"
import { client, errorMessage, orpc } from "@/lib/rpc"

import { RowIcon, SettingsSubsection } from "./settings-panel"

export function PasskeysSection(props: {
  oidcEnabled: boolean
  hasActivePassword: boolean
}) {
  const queryClient = useQueryClient()
  const passkeys = useQuery(() => orpc.account.passkeys.list.queryOptions())
  const linked = useQuery(() => ({
    ...orpc.account.oidc.get.queryOptions(),
    enabled: props.oidcEnabled,
  }))
  // The server refuses to remove the last way to sign in, so say so here.
  const isLast = () => {
    const methods =
      (passkeys.data?.length ?? 0) +
      (props.hasActivePassword ? 1 : 0) +
      (props.oidcEnabled && linked.data?.signsIn ? 1 : 0)
    return passkeys.isSuccess && methods <= 1
  }
  const removeDialog = createDialogState<Passkey | null>(null)

  const remove = useMutation(() => ({
    mutationFn: (id: string) => client.account.passkeys.remove({ id }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: orpc.account.key() })
      toast.success(tr("account.passkeys.removed"))
    },
    onError: (error) =>
      toast.error(tr("account.passkeys.removeFailed"), {
        description: errorMessage(error),
      }),
  }))

  return (
    <SettingsSubsection
      id="passkeys"
      title={tr("account.passkeys.title")}
      action={<AddPasskey />}
    >
      <Switch>
        <Match when={passkeys.isPending}>
          <Skeleton class="h-16 rounded-xl" />
        </Match>
        <Match when={passkeys.data?.length === 0}>
          <p class="text-muted-foreground text-sm">
            {tr("account.passkeys.empty")}
          </p>
        </Match>
        <Match when={passkeys.data}>
          {(list) => (
            <List>
              <For each={list()} keyed={(passkey) => passkey.id}>
                {(passkey) => (
                  <ListItem class="pr-2">
                    <RowIcon>
                      <Icon icon={KeyRound} />
                    </RowIcon>
                    <div class="min-w-0 flex-1">
                      <p class="truncate text-sm leading-5 font-medium">
                        {passkey().name ?? tr("account.passkeys.unnamed")}
                      </p>
                      <p class="text-muted-foreground text-13px truncate leading-5">
                        {passkeyDetails(passkey())}
                      </p>
                    </div>
                    <Show when={!isLast()}>
                      <Button
                        variant="ghost"
                        size="icon"
                        class="text-muted-foreground hover:text-destructive shrink-0"
                        aria-label={(() => {
                          const name = passkey().name
                          return name
                            ? tr("account.passkeys.removeNamed", { name })
                            : tr("account.passkeys.remove")
                        })()}
                        onClick={() => removeDialog.show(passkey())}
                      >
                        <Icon icon={Trash2} />
                      </Button>
                    </Show>
                  </ListItem>
                )}
              </For>
            </List>
          )}
        </Match>
      </Switch>

      <ConfirmDialog
        open={removeDialog.open()}
        title={(() => {
          const name = removeDialog.value()?.name
          return name
            ? tr("account.passkeys.removeTitle", { name })
            : tr("account.passkeys.removeTitleUnnamed")
        })()}
        description={tr("account.passkeys.removeDescription")}
        confirmLabel={tr("account.passkeys.remove")}
        cancelLabel={tr("account.cancel")}
        destructive
        pending={remove.isPending}
        onConfirm={() => {
          const removing = removeDialog.value()
          if (removing) remove.mutate(removing.id)
          removeDialog.close()
        }}
        onClose={removeDialog.close}
      />
    </SettingsSubsection>
  )
}

function passkeyDetails(passkey: Passkey): string {
  return [
    passkey.backedUp ? tr("account.passkeys.synced") : null,
    passkey.lastUsedAt
      ? tr("account.passkeys.used", {
          time: formatRelative(passkey.lastUsedAt),
        })
      : tr("account.passkeys.added", { date: formatDate(passkey.createdAt) }),
  ]
    .filter(Boolean)
    .join(" · ")
}

/** The section's add button and the dialog that names the new passkey. */
function AddPasskey() {
  const queryClient = useQueryClient()
  const [open, setOpen] = createSignal(false)
  const form = createForm({
    defaultValues: { passkeyName: "" },
    checks: {
      passkeyName: (value) =>
        PasskeyName.safeParse(value).error?.issues[0]?.message,
    },
    onSubmit: (values) => {
      if (add.isPending) return
      add.mutate(PasskeyName.parse(values.passkeyName) || null)
    },
  })
  const add = useMutation(() => ({
    mutationFn: (name: string | null) => addPasskey(name),
    onSuccess: async () => {
      setOpen(false)
      form.reset()
      await queryClient.invalidateQueries({ queryKey: orpc.account.key() })
      toast.success(tr("account.passkeys.addSucceeded"))
    },
    onError: (error) =>
      toast.error(tr("account.passkeys.addFailed"), {
        description: errorMessage(error),
      }),
  }))

  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Icon icon={Plus} />
        {tr("account.passkeys.add")}
      </Button>
      <Dialog open={open()} onOpenChange={(next) => setOpen(next)}>
        <DialogContent showCloseButton={false} class="gap-5 p-6 sm:max-w-md">
          <form
            class="contents"
            onSubmit={(event) => {
              event.preventDefault()
              void form.submit()
            }}
          >
            <DialogHeader>
              <DialogTitle>{tr("account.passkeys.addTitle")}</DialogTitle>
              <DialogDescription>
                {tr("account.passkeys.addDescription")}
              </DialogDescription>
            </DialogHeader>
            <TextField
              form={form}
              name="passkeyName"
              id="passkey-name"
              label={tr("account.passkeys.name")}
              placeholder={tr("account.passkeys.namePlaceholder")}
              maxlength={64}
            />
            <DialogFooter showCancelButton class="-mx-6 -mb-6 px-6 py-4">
              <SubmitButton form={form} pending={add.isPending}>
                {add.isPending
                  ? tr("account.passkeys.waiting")
                  : tr("account.passkeys.add")}
              </SubmitButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}

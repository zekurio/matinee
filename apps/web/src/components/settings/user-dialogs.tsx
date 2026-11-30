import {
  type AccessGroup,
  AdminCreateUserInput,
  type AdminUser,
  type CreatedAdminUser,
  type CreatedRecoveryLink,
  DisplayName,
  Password,
  Username,
} from "@matinee/contracts"
import type { JSX } from "@solidjs/web"
import { useMutation } from "@tanstack/solid-query"
import { Check, Copy } from "lucide"
import { For, onSettled, Show } from "solid-js"

import { tr } from "@/i18n"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/kit/alert-dialog"
import { Button } from "@/kit/button"
import { Dialog } from "@/kit/dialog"
import { FieldGroup } from "@/kit/field"
import { Icon } from "@/kit/icon"
import { Input } from "@/kit/input"
import { Spinner } from "@/kit/spinner"
import { toast } from "@/kit/toast"
import { createForm } from "@/lib/form"
import { SubmitButton, TextField } from "@/lib/form-fields"
import { formatDateTime } from "@/lib/format"
import { client, errorMessage } from "@/lib/rpc"
import { useActionFeedback } from "@/lib/use-action-feedback"
import type { UserAction } from "@/stores/users-panel"

import {
  FormColumn,
  FormColumns,
  FormDialogBody,
  FormDialogContent,
  FormDialogFooter,
  FormDialogForm,
  FormDialogHeader,
  FormSection,
} from "./form-dialog"
import { SwitchRow } from "./setting-controls"
import { SettingNote, SettingRows } from "./settings-panel"

/** Asks before an action on an account. A failure gets a toast. */
export function ConfirmDialog(props: {
  open: boolean
  title: string
  description: JSX.Element
  confirmLabel: string
  destructive?: boolean
  pending: boolean
  onConfirm: () => void
  onClose: () => void
}) {
  return (
    <AlertDialog
      open={props.open}
      onOpenChange={(next) => {
        if (!next && !props.pending) props.onClose()
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{props.title}</AlertDialogTitle>
          <AlertDialogDescription>{props.description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={props.pending}>
            {tr("users.dialog.cancel")}
          </AlertDialogCancel>
          <Button
            variant={props.destructive ? "destructive" : "default"}
            disabled={props.pending}
            onClick={() => props.onConfirm()}
          >
            <Show when={props.pending}>
              <Spinner />
            </Show>
            {props.confirmLabel}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

type ConfirmCopy = { title: string; description: string; confirmLabel: string }

/** The words for confirming `action` on `user`, by whose account it is. */
export function confirmCopy(
  action: UserAction,
  user: AdminUser,
  self: boolean,
): ConfirmCopy {
  const name = user.displayName ?? user.username
  if (action === "role") return roleChangeCopy(user, name, self)
  if (action === "disable") {
    return {
      title: self
        ? tr("users.disable.ownTitle")
        : tr("users.disable.title", { name }),
      description: self
        ? tr("users.disable.ownDescription")
        : tr("users.disable.description"),
      confirmLabel: self
        ? tr("users.disable.ownConfirm")
        : tr("users.disable.confirm"),
    }
  }
  if (action === "enable") {
    return {
      title: tr("users.enable.title", { name }),
      description: tr("users.enable.description"),
      confirmLabel: tr("users.enable.confirm"),
    }
  }
  if (action === "sign-out") {
    return {
      title: self
        ? tr("users.signOut.ownTitle")
        : tr("users.signOut.title", { name }),
      description: self
        ? tr("users.signOut.ownDescription")
        : tr("users.signOut.description"),
      confirmLabel: self
        ? tr("users.signOut.ownConfirm")
        : tr("users.signOut.confirm"),
    }
  }
  if (action === "revoke-tokens") {
    return {
      title: self
        ? tr("users.revokeTokens.ownTitle")
        : tr("users.revokeTokens.title", { name }),
      description: tr("users.revokeTokens.description"),
      confirmLabel: tr("users.revokeTokens.confirm"),
    }
  }
  if (action === "unlink-oidc") {
    return {
      title: self
        ? tr("users.unlinkOidc.ownTitle")
        : tr("users.unlinkOidc.title", { name }),
      description: self
        ? tr("users.unlinkOidc.ownDescription")
        : tr("users.unlinkOidc.description"),
      confirmLabel: tr("users.unlinkOidc.confirm"),
    }
  }
  return {
    title: self
      ? tr("users.delete.ownTitle")
      : tr("users.delete.title", { name }),
    description: self
      ? tr("users.delete.ownDescription")
      : tr("users.delete.description"),
    confirmLabel: self
      ? tr("users.delete.ownConfirm")
      : tr("users.delete.confirm"),
  }
}

/** The words for confirming a role change, by direction and whose it is. */
function roleChangeCopy(
  user: AdminUser,
  name: string,
  self: boolean,
): ConfirmCopy {
  if (user.role === "user") {
    return {
      title: tr("users.role.makeTitle", { name }),
      description: tr("users.role.makeDescription"),
      confirmLabel: tr("users.role.makeConfirm"),
    }
  }
  if (self) {
    return {
      title: tr("users.role.stepDownTitle"),
      description: tr("users.role.stepDownDescription"),
      confirmLabel: tr("users.role.stepDownConfirm"),
    }
  }
  return {
    title: tr("users.role.removeTitle", { name }),
    description: tr("users.role.removeDescription"),
    confirmLabel: tr("users.role.removeConfirm"),
  }
}

type CreateUserValues = {
  username: string
  displayName: string
  password: string
  createRecoveryLink: boolean
  expiresAt: string
  groupIds: string[]
}

function parseExpiryDate(value: string): Date | null {
  const trimmed = value.trim()
  if (!trimmed) return null
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed)
  if (!match) return null
  const date = new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    23,
    59,
    59,
  )
  return Number.isNaN(date.getTime()) ? null : date
}

/** Pre-creates a local account from Settings -> Users. */
export function CreateUserDialog(props: {
  open: boolean
  passwordsOn: boolean
  passkeysOn: boolean
  groups: AccessGroup[]
  onOpenChange: (open: boolean) => void
  onCreated: (created: CreatedAdminUser) => void
}) {
  return (
    <Dialog open={props.open} onOpenChange={(open) => props.onOpenChange(open)}>
      <FormDialogContent width={props.groups.length > 0 ? "md" : "sm"}>
        <CreateUserForm
          passwordsOn={props.passwordsOn}
          passkeysOn={props.passkeysOn}
          groups={props.groups}
          onCreated={props.onCreated}
        />
      </FormDialogContent>
    </Dialog>
  )
}

function CreateUserForm(props: {
  passwordsOn: boolean
  passkeysOn: boolean
  groups: AccessGroup[]
  onCreated: (created: CreatedAdminUser) => void
}) {
  const canRecover = () => props.passwordsOn || props.passkeysOn
  const create = useMutation(() => ({
    mutationFn: (input: AdminCreateUserInput) =>
      client.admin.users.create(input),
    onSuccess: (created: CreatedAdminUser) => props.onCreated(created),
    onError: (error: Error) => toast.error(errorMessage(error)),
  }))

  const form = createForm<CreateUserValues>({
    defaultValues: {
      username: "",
      displayName: "",
      password: "",
      createRecoveryLink: false,
      expiresAt: "",
      groupIds: [],
    },
    checks: {
      username: Username,
      displayName: DisplayName,
      password: (value) => {
        if (!value) return undefined
        const result = Password["~standard"].validate(value)
        if (result instanceof Promise) return undefined
        return result.issues?.[0]?.message
      },
      expiresAt: (value) => {
        if (!value.trim()) return undefined
        const parsed = parseExpiryDate(value)
        if (!parsed || parsed.getTime() <= Date.now()) {
          return "Choose an expiration date in the future."
        }
        return undefined
      },
    },
    onSubmit: (values) => {
      const expiresAt = parseExpiryDate(values.expiresAt)
      const payload: AdminCreateUserInput = {
        username: values.username,
        createRecoveryLink: canRecover() && values.createRecoveryLink,
        groupIds: [...values.groupIds],
      }
      if (values.displayName.trim()) payload.displayName = values.displayName
      if (values.password) payload.password = values.password
      if (expiresAt) payload.expiresAt = expiresAt
      create.mutate(AdminCreateUserInput.parse(payload))
    },
  })

  onSettled(() => {
    form.reset({
      username: "",
      displayName: "",
      password: "",
      createRecoveryLink: false,
      expiresAt: "",
      groupIds: [],
    })
  })

  const fields = () => (
    <FieldGroup>
      <TextField
        form={form}
        name="username"
        label={tr("users.create.username")}
        maxlength={32}
        autocomplete="off"
      />
      <TextField
        form={form}
        name="displayName"
        label={tr("users.create.displayName")}
        maxlength={64}
        autocomplete="off"
      />
      <Show when={props.passwordsOn}>
        <TextField
          form={form}
          name="password"
          type="password"
          label={tr("users.create.password")}
          description={tr("users.create.passwordHint")}
          autocomplete="new-password"
        />
      </Show>
      <TextField
        form={form}
        name="expiresAt"
        type="date"
        label={tr("users.create.expiresAt")}
        description={tr("users.create.expiresAtHint")}
      />
      <Show when={canRecover()}>
        <SettingRows>
          <SwitchRow
            title={tr("users.create.recoveryLink")}
            footer={
              <SettingNote>{tr("users.create.recoveryLinkHint")}</SettingNote>
            }
            checked={form.values().createRecoveryLink}
            onChange={(on) => form.set("createRecoveryLink", on)}
          />
        </SettingRows>
      </Show>
    </FieldGroup>
  )

  return (
    <FormDialogForm onSubmit={() => void form.submit()}>
      <FormDialogHeader
        title={tr("users.create.title")}
        description={tr("users.create.description")}
      />
      <FormDialogBody>
        <Show when={props.groups.length > 0} fallback={fields()}>
          <FormColumns>
            <FormColumn>{fields()}</FormColumn>
            <FormColumn>
              <FormSection
                title={tr("users.create.groups")}
                description={tr("users.create.groupsHint")}
              >
                <SettingRows>
                  <For each={props.groups} keyed={(group) => group.id}>
                    {(group) => (
                      <SwitchRow
                        title={group().name}
                        checked={form.values().groupIds.includes(group().id)}
                        onChange={(on) => {
                          const ids = form.values().groupIds
                          form.set(
                            "groupIds",
                            on
                              ? [...ids, group().id]
                              : ids.filter((id) => id !== group().id),
                          )
                        }}
                      />
                    )}
                  </For>
                </SettingRows>
              </FormSection>
            </FormColumn>
          </FormColumns>
        </Show>
      </FormDialogBody>
      <FormDialogFooter>
        <SubmitButton form={form} pending={create.isPending}>
          {tr("users.create.submit")}
        </SubmitButton>
      </FormDialogFooter>
    </FormDialogForm>
  )
}

/** Shows a newly generated one-time recovery link once so an admin can share it. */
export function RecoveryLinkDialog(props: {
  open: boolean
  name: string
  link: CreatedRecoveryLink | null
  onClose: () => void
}) {
  const action = useActionFeedback({ successDuration: 1500 })
  const copied = () => action.feedback().state === "success"
  return (
    <Dialog
      open={props.open}
      onOpenChange={(open) => {
        if (!open) props.onClose()
      }}
      disablePointerDismissal
    >
      <FormDialogContent width="md">
        <Show when={props.link}>
          {(link) => (
            <div class="flex min-h-0 flex-1 flex-col">
              <FormDialogHeader
                title={tr("users.recovery.title", { name: props.name })}
                description={tr("users.recovery.description", {
                  date: formatDateTime(link().expiresAt),
                })}
              />
              <FormDialogBody>
                <div class="flex gap-2">
                  <Input
                    readonly
                    value={link().url}
                    aria-label={tr("users.recovery.label")}
                    class="text-13px font-mono"
                    onFocus={(event) => event.currentTarget.select()}
                  />
                  <Button
                    variant="outline"
                    class="shrink-0"
                    onClick={() =>
                      void action.run(() =>
                        navigator.clipboard.writeText(link().url),
                      )
                    }
                  >
                    <Show when={copied()} fallback={<Icon icon={Copy} />}>
                      <Icon icon={Check} />
                    </Show>
                    {copied()
                      ? tr("users.recovery.copied")
                      : tr("users.recovery.copy")}
                  </Button>
                </div>
              </FormDialogBody>
              <FormDialogFooter cancel={false}>
                <Button onClick={() => props.onClose()}>
                  {tr("users.recovery.done")}
                </Button>
              </FormDialogFooter>
            </div>
          )}
        </Show>
      </FormDialogContent>
    </Dialog>
  )
}

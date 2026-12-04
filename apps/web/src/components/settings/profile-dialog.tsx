import {
  type ProfileCreateInput,
  ProfilePin,
  type ProfileUpdateInput,
  type ViewerProfile,
  ViewerProfileName,
} from "@matinee/contracts"
import { useQuery } from "@tanstack/solid-query"
import { ImageUp, Trash2 } from "lucide"
import { createSignal, onSettled, Show, snapshot } from "solid-js"

import { ProfileAvatar } from "@/components/user-avatar"
import { tr } from "@/i18n"
import { Button } from "@/kit/button"
import { Dialog } from "@/kit/dialog"
import { Icon } from "@/kit/icon"
import { Spinner } from "@/kit/spinner"
import { toast } from "@/kit/toast"
import { prepareAvatar } from "@/lib/avatar"
import { createForm, type Form } from "@/lib/form"
import { SubmitButton, TextField } from "@/lib/form-fields"
import { errorMessage, orpc } from "@/lib/rpc"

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
import {
  type LimitValues,
  limitsOf,
  limitValuesOf,
  ProfileLimitsFields,
} from "./profile-limits"
import { SettingWarning } from "./setting-controls"

/**
 * What the profile editor calls: the account's own procedures, or an
 * admin's for another account. Those an admin lacks are left out.
 */
export type ProfileApi = {
  create: (input: ProfileCreateInput) => Promise<ViewerProfile>
  update: (input: ProfileUpdateInput) => Promise<ViewerProfile>
  setPin?: (id: string, pin: string) => Promise<ViewerProfile>
  clearPin: (id: string) => Promise<ViewerProfile>
  uploadAvatar?: (id: string, file: File) => Promise<ViewerProfile>
  removeAvatar?: (id: string) => Promise<ViewerProfile>
  /** Shows the change wherever the profiles are listed. */
  saved: () => Promise<void>
}

type ProfileValues = { name: string; pin: string; limits: LimitValues }

/** Only digits, eight at most, as a PIN holds. */
function typedPin(text: string): string {
  return text.replace(/\D/g, "").slice(0, 8)
}

/** Creates a profile, or edits one. The primary profile takes no limits. */
export function ProfileDialog(props: {
  /** Unset for a new profile. */
  profile?: ViewerProfile
  open: boolean
  api: ProfileApi
  /** Whether the primary profile has a PIN, for the warning without one. */
  primaryHasPin: boolean
  onOpenChange: (open: boolean) => void
}) {
  // A form of its own for each profile, as its values start from it.
  const editing = () => ({ profile: props.profile })
  return (
    <Dialog open={props.open} onOpenChange={(open) => props.onOpenChange(open)}>
      <FormDialogContent width="xl">
        <Show when={editing()} keyed>
          {(entry) => (
            <ProfileForm
              profile={entry.profile}
              api={props.api}
              primaryHasPin={props.primaryHasPin}
              onDone={() => props.onOpenChange(false)}
            />
          )}
        </Show>
      </FormDialogContent>
    </Dialog>
  )
}

function ProfileForm(props: {
  profile?: ViewerProfile
  api: ProfileApi
  primaryHasPin: boolean
  onDone: () => void
}) {
  const libraries = useQuery(() => orpc.libraries.list.queryOptions())
  const librariesData = () => (libraries.isSuccess ? libraries.data : undefined)
  // Seeded once from the profile it opened with; a plain copy, as the form
  // clones what it starts from.
  const start = props.profile && snapshot(props.profile)
  const primary = start?.isPrimary ?? false
  // The profile as the server last sent it, for its picture and PIN.
  const [current, setCurrent] = createSignal(start)
  // A picture picked for a profile that doesn't exist yet goes up once it does.
  const [picked, setPicked] = createSignal<{ file: File; url: string } | null>(
    null,
  )
  onSettled(() => () => {
    const file = picked()
    if (file) URL.revokeObjectURL(file.url)
  })

  const save = async (values: ProfileValues) => {
    const limits = limitsOf(values.limits)
    const existing = current()
    if (!existing) {
      const created = await props.api.create({
        name: values.name.trim(),
        ...(values.pin && { pin: values.pin }),
        limits,
      })
      const file = picked()
      if (file && props.api.uploadAvatar) {
        // The profile exists either way; a picture that fails says so.
        await props.api
          .uploadAvatar(created.id, await prepareAvatar(file.file))
          .catch((error: Error) =>
            toast.error(tr("profiles.dialog.pictureFailed"), {
              description: errorMessage(error),
            }),
          )
      }
      return
    }
    await props.api.update({
      id: existing.id,
      name: values.name.trim(),
      ...(!existing.isPrimary && { limits }),
    })
    if (values.pin && props.api.setPin) {
      await props.api.setPin(existing.id, values.pin)
    }
  }

  const form = createForm<ProfileValues>({
    defaultValues: {
      name: start?.name ?? "",
      pin: "",
      limits: limitValuesOf(start?.limits ?? null),
    },
    checks: {
      name: ViewerProfileName,
      pin: (pin) => (pin === "" ? undefined : problemOf(pin)),
    },
    onSubmit: async (values) => {
      try {
        await save(values)
      } catch (error) {
        toast.error(errorMessage(error))
        return
      }
      await props.api.saved()
      props.onDone()
    },
  })
  const values = () => form.values()

  const restricted = () => !primary && limitsOf(values().limits) !== null
  const set = (patch: Partial<LimitValues>) =>
    form.set("limits", { ...snapshot(values().limits), ...patch })

  return (
    <FormDialogForm onSubmit={() => void form.submit()}>
      <FormDialogHeader
        title={
          start
            ? tr("profiles.dialog.editTitle", { name: start.name })
            : tr("profiles.dialog.newTitle")
        }
        description={
          primary
            ? tr("profiles.dialog.primaryDescription")
            : tr("profiles.dialog.description")
        }
      />
      <FormDialogBody>
        <Show when={restricted() && !props.primaryHasPin}>
          <SettingWarning>{tr("profiles.dialog.noPrimaryPin")}</SettingWarning>
        </Show>
        <FormColumns>
          <FormColumn>
            <FormSection title={tr("profiles.dialog.profile")}>
              <div class="flex items-center gap-4">
                <PictureControl
                  profile={current()}
                  name={values().name}
                  picked={picked()?.url ?? null}
                  api={props.api}
                  onPick={(file) => {
                    const before = picked()
                    if (before) URL.revokeObjectURL(before.url)
                    setPicked(
                      file ? { file, url: URL.createObjectURL(file) } : null,
                    )
                  }}
                  onChanged={setCurrent}
                />
                <div class="min-w-0 flex-1">
                  <TextField
                    form={form}
                    name="name"
                    label={tr("profiles.dialog.name")}
                    placeholder={tr("profiles.dialog.namePlaceholder")}
                    maxlength={64}
                    autocomplete="off"
                    revealEmptyOnBlur={false}
                  />
                </div>
              </div>
            </FormSection>
            <PinSection
              profile={current()}
              form={form}
              api={props.api}
              onChanged={setCurrent}
            />
          </FormColumn>
          <FormColumn>
            <Show
              when={!primary}
              fallback={
                <p class="text-muted-foreground text-13px leading-5">
                  {tr("profiles.dialog.primaryLimits")}
                </p>
              }
            >
              <ProfileLimitsFields
                value={values().limits}
                libraries={librariesData()}
                onChange={set}
              />
            </Show>
          </FormColumn>
        </FormColumns>
      </FormDialogBody>
      <FormDialogFooter>
        <SubmitButton form={form} disabled={!values().name.trim()}>
          {start ? tr("profiles.dialog.save") : tr("profiles.dialog.create")}
        </SubmitButton>
      </FormDialogFooter>
    </FormDialogForm>
  )
}

/** The contract's message for a PIN that isn't one, if any. */
function problemOf(pin: string): string | undefined {
  const result = ProfilePin.safeParse(pin)
  return result.success ? undefined : result.error.issues[0]?.message
}

/**
 * The PIN: one to set with a new profile, or for one that exists, its
 * state, a new one to save with the rest, and removing it now.
 */
function PinSection(props: {
  profile: ViewerProfile | undefined
  form: Form<ProfileValues>
  api: ProfileApi
  onChanged: (profile: ViewerProfile) => void
}) {
  const [clearing, setClearing] = createSignal(false)
  // An admin can't set another account's PIN, only clear a forgotten one.
  const maySet = () => !props.profile || props.api.setPin !== undefined
  const clear = async (profile: ViewerProfile) => {
    setClearing(true)
    try {
      props.onChanged(await props.api.clearPin(profile.id))
      toast.success(tr("profiles.pin.cleared", { name: profile.name }))
      await props.api.saved()
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setClearing(false)
    }
  }
  return (
    <FormSection
      title={tr("profiles.pin.section")}
      description={tr("profiles.pin.sectionHint")}
    >
      <Show when={props.profile?.hasPin && props.profile}>
        {(profile) => (
          <div class="flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-2.5">
            <p class="text-sm">{tr("profiles.pin.isSet")}</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={clearing()}
              onClick={() => void clear(profile())}
            >
              <Show when={clearing()} fallback={<Icon icon={Trash2} />}>
                <Spinner />
              </Show>
              {tr("profiles.pin.clear")}
            </Button>
          </div>
        )}
      </Show>
      <Show when={maySet()}>
        <TextField
          form={props.form}
          name="pin"
          label={
            props.profile?.hasPin
              ? tr("profiles.pin.change")
              : tr("profiles.pin.new")
          }
          description={
            props.profile?.hasPin
              ? tr("profiles.pin.changeHint")
              : tr("profiles.pin.newHint")
          }
          type="password"
          inputmode="numeric"
          autocomplete="new-password"
          maxlength={8}
          class="font-mono tracking-[0.3em]"
          format={typedPin}
          revealEmptyOnBlur={false}
        />
      </Show>
    </FormSection>
  )
}

/**
 * The profile's picture, which changes at once for a profile that
 * exists, and goes up with a new one once it's created.
 */
function PictureControl(props: {
  profile: ViewerProfile | undefined
  name: string
  picked: string | null
  api: ProfileApi
  onPick: (file: File | null) => void
  onChanged: (profile: ViewerProfile) => void
}) {
  let fileInput: HTMLInputElement | undefined
  const [busy, setBusy] = createSignal(false)
  const shown = () => ({
    name: props.name.trim() || "?",
    avatarUrl: props.picked ?? props.profile?.avatarUrl ?? null,
  })
  const run = async (change: () => Promise<ViewerProfile>) => {
    setBusy(true)
    try {
      props.onChanged(await change())
      await props.api.saved()
    } catch (error) {
      toast.error(tr("profiles.dialog.pictureFailed"), {
        description: errorMessage(error),
      })
    } finally {
      setBusy(false)
    }
  }
  const upload = (file: File) => {
    const profile = props.profile
    const send = props.api.uploadAvatar
    if (!profile) {
      props.onPick(file)
      return
    }
    if (!send) return
    void run(async () => send(profile.id, await prepareAvatar(file)))
  }
  const remove = () => {
    const profile = props.profile
    const send = props.api.removeAvatar
    if (!profile) {
      props.onPick(null)
      return
    }
    if (send) void run(() => send(profile.id))
  }
  const hasPicture = () => shown().avatarUrl !== null

  return (
    <div class="flex shrink-0 flex-col items-center gap-1.5">
      <div class="relative">
        <ProfileAvatar profile={shown()} class="size-16 text-2xl" />
        <Show when={busy()}>
          <span class="absolute inset-0 grid place-items-center rounded-full bg-black/50 text-white">
            <Spinner />
          </span>
        </Show>
      </div>
      <Show when={props.api.uploadAvatar}>
        <div class="flex gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            disabled={busy()}
            aria-label={tr("account.picture.upload")}
            onClick={() => fileInput?.click()}
          >
            <Icon icon={ImageUp} />
          </Button>
          <Show when={hasPicture()}>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              disabled={busy()}
              aria-label={tr("account.picture.remove")}
              onClick={remove}
            >
              <Icon icon={Trash2} />
            </Button>
          </Show>
        </div>
        <input
          ref={(el) => (fileInput = el)}
          type="file"
          accept="image/*"
          hidden
          onChange={(event) => {
            const file = event.currentTarget.files?.[0]
            event.currentTarget.value = ""
            if (file) upload(file)
          }}
        />
      </Show>
    </div>
  )
}

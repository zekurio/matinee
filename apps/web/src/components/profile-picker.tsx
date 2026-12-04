import { ProfilePin, type User, type ViewerProfile } from "@matinee/contracts"
import { useMutation, useQuery } from "@tanstack/solid-query"
import { Lock, LockOpen, LogOut } from "lucide"
import {
  createMemo,
  createSignal,
  For,
  onSettled,
  type ParentProps,
  Show,
} from "solid-js"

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
import { Spinner } from "@/kit/spinner"
import { toast } from "@/kit/toast"
import { createForm } from "@/lib/form"
import { SubmitButton, TextField } from "@/lib/form-fields"
import { client, errorMessage } from "@/lib/rpc"
import { useSignOut } from "@/lib/sign-out"
import {
  profileKind,
  useSwitchProfile,
  viewingProfilesOptions,
} from "@/lib/viewing-profiles"
import { profileChosen, profileEpoch } from "@/stores/profile"

import { Logo } from "./brand"
import { ProfileAvatar } from "./user-avatar"

/*
 * "Who's watching?": the screen a tab opens on while it hasn't picked a
 * profile and the account has more than one, or while the profile it acts
 * as waits for its PIN. Nothing else renders under it, since the server
 * turns a locked profile's requests down.
 */

/** Only digits, eight at most, as a PIN holds. */
function typedPin(text: string): string {
  return text.replace(/\D/g, "").slice(0, 8)
}

/**
 * Shows the app as the tab's profile, or the picker until there is one
 * to show it as. A switch builds the app again, as a language switch does,
 * so every query and live stream starts over as the new profile.
 */
export function ProfileGate(props: ParentProps<{ user: User }>) {
  // One object per switch, so the keyed `Show` builds its children again.
  const build = createMemo(() => ({ epoch: profileEpoch() }))
  return (
    <Show when={build()} keyed>
      {(_build) => <GateBody user={props.user}>{props.children}</GateBody>}
    </Show>
  )
}

/** Inside the boundary, so its list is asked for again after each switch. */
function GateBody(props: ParentProps<{ user: User }>) {
  const list = useQuery(() => viewingProfilesOptions())
  const profiles = () =>
    list.isSuccess ? list.data.profiles : [props.user.activeProfile]
  const locked = () => !props.user.activeProfile.unlocked
  const picking = createMemo(() => {
    if (locked()) return true
    if (props.user.pinnedProfileId !== null || profileChosen()) return false
    return list.isSuccess && list.data.profiles.length > 1
  })

  return (
    <Show
      when={!picking()}
      fallback={
        <ProfilePicker
          user={props.user}
          profiles={profiles()}
          // A tab that picked its profile and finds it locked again, as
          // after twelve hours, asks for the PIN straight away.
          prompt={
            locked() && (profileChosen() || props.user.pinnedProfileId !== null)
          }
        />
      }
    >
      {props.children}
    </Show>
  )
}

function ProfilePicker(props: {
  user: User
  profiles: readonly ViewerProfile[]
  prompt: boolean
}) {
  const switchProfile = useSwitchProfile()
  const signOut = useSignOut()
  const [asking, setAsking] = createSignal<ViewerProfile | null>(null)
  const [open, setOpen] = createSignal(false)
  const [switching, setSwitching] = createSignal<string | null>(null)
  const pinned = () => props.user.pinnedProfileId !== null

  const ask = (profile: ViewerProfile) => {
    setAsking(profile)
    setOpen(true)
  }
  const go = async (profile: ViewerProfile) => {
    setSwitching(profile.id)
    try {
      await switchProfile(profile.id, props.user.activeProfile)
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setSwitching(null)
    }
  }
  const pick = (profile: ViewerProfile) => {
    if (switching() !== null) return
    if (profile.hasPin && !profile.unlocked) ask(profile)
    else void go(profile)
  }

  onSettled(() => {
    if (!props.prompt) return
    const active = props.profiles.find(
      (profile) => profile.id === props.user.activeProfile.id,
    )
    ask(active ?? props.user.activeProfile)
  })

  return (
    <main class="relative flex min-h-dvh flex-col items-center px-4 pt-[env(safe-area-inset-top)] pb-[max(2rem,env(safe-area-inset-bottom))]">
      <header class="flex h-20 w-full max-w-5xl items-center px-2">
        <Logo class="text-2xl" />
      </header>
      <div class="flex w-full max-w-4xl flex-1 flex-col items-center justify-center gap-10 pb-[8vh]">
        <h1 class="sm:text-30px text-center text-2xl font-semibold tracking-tight">
          {pinned()
            ? tr("profiles.picker.locked")
            : tr("profiles.picker.title")}
        </h1>
        <ul class="flex flex-wrap justify-center gap-x-6 gap-y-8 sm:gap-x-10">
          <For each={props.profiles} keyed={(profile) => profile.id}>
            {(profile) => (
              <li>
                <ProfileTile
                  profile={profile()}
                  busy={switching() === profile().id}
                  disabled={switching() !== null}
                  onPick={() => pick(profile())}
                />
              </li>
            )}
          </For>
        </ul>
        <Button
          variant="ghost"
          disabled={signOut.isPending}
          onClick={() => signOut.mutate()}
        >
          <Show when={signOut.isPending} fallback={<Icon icon={LogOut} />}>
            <Spinner />
          </Show>
          {tr("shell.signOut")}
        </Button>
      </div>
      <PinDialog
        profile={asking()}
        open={open()}
        onOpenChange={setOpen}
        onUnlocked={(profile) => {
          setOpen(false)
          void go(profile)
        }}
      />
    </main>
  )
}

function ProfileTile(props: {
  profile: ViewerProfile
  busy: boolean
  disabled: boolean
  onPick: () => void
}) {
  const locked = () => props.profile.hasPin && !props.profile.unlocked
  const kind = () => profileKind(props.profile)
  return (
    <button
      type="button"
      disabled={props.disabled}
      aria-label={
        locked()
          ? tr("profiles.picker.pickLocked", { name: props.profile.name })
          : tr("profiles.picker.pick", { name: props.profile.name })
      }
      onClick={() => props.onPick()}
      class="group flex w-28 flex-col items-center gap-3 outline-none disabled:cursor-default sm:w-32"
    >
      <span class="group-focus-visible:ring-ring group-focus-visible:ring-offset-background relative grid rounded-full transition-transform duration-200 group-focus-visible:ring-2 group-focus-visible:ring-offset-4 group-enabled:group-hover:scale-105 group-enabled:group-active:scale-[0.97] motion-reduce:transition-none">
        <ProfileAvatar
          profile={props.profile}
          class="size-24 text-4xl sm:size-28"
        />
        <Show when={props.busy}>
          <span class="absolute inset-0 grid place-items-center rounded-full bg-black/50 text-white">
            <Spinner />
          </span>
        </Show>
        <Show when={props.profile.hasPin}>
          <span class="bg-background text-muted-foreground absolute right-0 bottom-0 grid size-8 place-items-center rounded-full border [&_svg]:size-4">
            <Icon icon={locked() ? Lock : LockOpen} />
          </span>
        </Show>
      </span>
      <span class="flex w-full min-w-0 flex-col items-center">
        <span class="text-foreground w-full truncate text-center text-sm font-medium">
          {props.profile.name}
        </span>
        <Show when={kind()}>
          {(text) => (
            <span class="text-muted-foreground w-full truncate text-center text-xs">
              {text()}
            </span>
          )}
        </Show>
      </span>
    </button>
  )
}

/** Asks for a profile's PIN, and unlocks it on this session. */
function PinDialog(props: {
  profile: ViewerProfile | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onUnlocked: (profile: ViewerProfile) => void
}) {
  return (
    <Dialog open={props.open} onOpenChange={(open) => props.onOpenChange(open)}>
      <DialogContent class="gap-5 p-6 sm:max-w-sm">
        {/* A form of its own for each profile, so a PIN never carries over. */}
        <Show when={props.profile} keyed>
          {(profile) => (
            <PinForm
              profile={profile}
              onUnlocked={() => props.onUnlocked(profile)}
            />
          )}
        </Show>
      </DialogContent>
    </Dialog>
  )
}

function PinForm(props: { profile: ViewerProfile; onUnlocked: () => void }) {
  const [refusal, setRefusal] = createSignal<string | null>(null)
  const unlock = useMutation(() => ({
    mutationFn: (pin: string) =>
      client.account.profiles.unlock({ id: props.profile.id, pin }),
  }))
  const form = createForm({
    defaultValues: { pin: "" },
    checks: { pin: ProfilePin },
    onSubmit: async (values) => {
      setRefusal(null)
      try {
        await unlock.mutate(values.pin)
      } catch (error) {
        setRefusal(errorMessage(error))
        form.reset({ pin: "" })
        return
      }
      props.onUnlocked()
    },
  })

  return (
    <form
      class="flex flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault()
        void form.submit()
      }}
    >
      <DialogHeader class="items-center text-center">
        <ProfileAvatar profile={props.profile} class="mb-2 size-16 text-2xl" />
        <DialogTitle>
          {tr("profiles.pin.title", { name: props.profile.name })}
        </DialogTitle>
        <DialogDescription>{tr("profiles.pin.description")}</DialogDescription>
      </DialogHeader>
      <TextField
        form={form}
        name="pin"
        label={tr("profiles.pin.label")}
        type="password"
        inputmode="numeric"
        autocomplete="off"
        maxlength={8}
        autofocus
        class="text-center font-mono tracking-[0.5em]"
        format={typedPin}
        onInput={() => setRefusal(null)}
        revealEmptyOnBlur={false}
        serverError={refusal()}
      />
      <SubmitButton form={form} size="lg" pending={unlock.isPending}>
        {tr("profiles.pin.unlock")}
      </SubmitButton>
    </form>
  )
}

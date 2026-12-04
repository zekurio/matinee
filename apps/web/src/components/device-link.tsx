import { ORPCError } from "@matinee/client"
import {
  type DeviceRequest,
  DEVICE_SCOPE_PLATFORMS,
  formatUserCode,
  USER_CODE_LETTERS,
  UserCode,
  type ViewerProfile,
} from "@matinee/contracts"
import type { JSX } from "@solidjs/web"
import { useMutation, useQuery } from "@tanstack/solid-query"
import { getRouteApi } from "@tanstack/solid-router"
import { Check, RefreshCw } from "lucide"
import {
  type Component,
  createMemo,
  createSignal,
  Match,
  onSettled,
  Show,
  Switch,
} from "solid-js"

import { DeviceCard } from "@/components/device-card"
import { SelectRow, SwitchRow } from "@/components/settings/setting-controls"
import { SettingRows } from "@/components/settings/settings-panel"
import { tr } from "@/i18n"
import { trRich } from "@/i18n/solid"
import { Button } from "@/kit/button"
import { Icon } from "@/kit/icon"
import { Skeleton } from "@/kit/skeleton"
import { Spinner } from "@/kit/spinner"
import { toast } from "@/kit/toast"
import { deviceLabel } from "@/lib/devices"
import { createForm } from "@/lib/form"
import { SubmitButton, TextField } from "@/lib/form-fields"
import { client, errorMessage, orpc } from "@/lib/rpc"
import { actsForAccount, viewingProfilesOptions } from "@/lib/viewing-profiles"

const authed = getRouteApi("/_authed")

/*
 * Signing in a device by the code it shows, for the /link page and the
 * dialog in Settings → Account. Each step names itself through `Frame`:
 * the page's screen, or the dialog's header.
 */

export type DeviceLinkFrame = Component<{
  title: string
  description?: JSX.Element
  children: JSX.Element
}>

// What isn't a code's letter. The second also lets spaces and dashes pass.
const NOT_CODE_LETTERS = new RegExp(`[^${USER_CODE_LETTERS}]`, "g")
const NOT_IN_CODE = new RegExp(`[^${USER_CODE_LETTERS}\\s-]`, "iu")

/**
 * What's typed into the code field, as far as it can be a code: its
 * letters in capitals, eight at most, with the dash once the second half
 * starts. Adding the dash only then lets Backspace remove it.
 */
function typedUserCode(text: string): string {
  const letters = text.toUpperCase().replace(NOT_CODE_LETTERS, "").slice(0, 8)
  return letters.length > 4
    ? `${letters.slice(0, 4)}-${letters.slice(4)}`
    : letters
}

/** The first character in `text` that no code has, besides spaces and dashes. */
function notInCode(text: string): string | undefined {
  return NOT_IN_CODE.exec(text)?.[0]
}

/** The field for the code a TV or app shows. Hands it on as `BCDF-GHJK`. */
export function DeviceCodeForm(props: {
  code?: string
  onSubmit: (userCode: string) => void
}) {
  const form = createForm({
    defaultValues: { code: "" },
    checks: { code: UserCode },
    onSubmit: (values) => props.onSubmit(formatUserCode(values.code)),
  })
  // A character typed that no code has, said at once rather than on submit.
  const [rejected, setRejected] = createSignal<string>()
  const rejectedMessage = () => {
    const character = rejected()
    return character === undefined
      ? null
      : tr("link.device.notInCode", { character })
  }
  // A starting code, as from the address; the form keeps what's typed.
  onSettled(() => {
    const code = props.code
    if (!code) return
    setRejected(notInCode(code))
    form.reset({ code: typedUserCode(code) })
  })

  return (
    <form
      class="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault()
        void form.submit()
      }}
    >
      <TextField
        form={form}
        name="code"
        id="device-code"
        label={tr("link.device.code")}
        placeholder="BCDF-GHJK"
        class="font-mono tracking-wider"
        autocomplete="off"
        autocapitalize="characters"
        spellcheck={false}
        format={typedUserCode}
        // Runs before the field drops what no code has.
        onInput={(event) => setRejected(notInCode(event.currentTarget.value))}
        serverError={rejectedMessage()}
      />
      <SubmitButton form={form} size="lg">
        {tr("link.device.continue")}
      </SubmitButton>
    </form>
  )
}

/** How the device signs in, as the person approving it picks. */
type Approval = {
  profileId: string | undefined
  /** Keep the device on that profile, so it can't switch. */
  pin: boolean
  scope: "full" | "device"
}

/**
 * The device a code belongs to, for the person to check, and approving it.
 * `done` follows the approval, `again` a code that is gone.
 */
export function DeviceApproval(props: {
  userCode: string
  Frame: DeviceLinkFrame
  done: JSX.Element
  again: JSX.Element
}) {
  const context = authed.useRouteContext()
  const wholeAccount = () => actsForAccount(context().user)
  const profiles = useQuery(() => ({
    ...viewingProfilesOptions(),
    enabled: wholeAccount(),
  }))
  const [chosen, setChosen] = createSignal<ViewerProfile | null>(null)
  const approve = useMutation(() => ({
    mutationFn: (approval: Approval) =>
      client.auth.device.approve({ userCode: props.userCode, ...approval }),
    onError: (error) => toast.error(errorMessage(error)),
  }))
  const request = useQuery(() => ({
    ...orpc.auth.device.get.queryOptions({
      input: { userCode: props.userCode },
    }),
    // Once approved, the code is used up; asking again would only say so.
    // Only the whole account approves one, so nobody else asks.
    enabled: !approve.isSuccess && wholeAccount(),
    staleTime: 0,
  }))
  const several = () => profiles.isSuccess && profiles.data.profiles.length > 1
  const name = () => {
    const profile =
      chosen() ??
      (profiles.isSuccess
        ? profiles.data.profiles.find((entry) => entry.isPrimary)
        : undefined)
    return several() && profile
      ? profile.name
      : (context().user.displayName ?? context().user.username)
  }
  const gone = () =>
    request.error instanceof ORPCError && request.error.code === "NOT_FOUND"

  return (
    <Switch>
      <Match when={!wholeAccount()}>
        <props.Frame
          title={tr("link.device.title")}
          description={tr("link.device.mainOnly")}
        >
          {props.done}
        </props.Frame>
      </Match>
      <Match when={approve.isSuccess && request.data}>
        {(device) => (
          <props.Frame
            title={tr("link.device.signedIn")}
            description={tr("link.device.signedInDescription", {
              device: deviceLabel(device().deviceName, device().platform),
              name: name(),
            })}
          >
            {props.done}
          </props.Frame>
        )}
      </Match>
      <Match when={request.isPending}>
        <props.Frame title={tr("link.device.title")}>
          <Skeleton class="h-16 rounded-xl" />
        </props.Frame>
      </Match>
      <Match when={request.isError}>
        <props.Frame
          title={
            gone() ? tr("link.device.codeGone") : tr("link.device.lookupFailed")
          }
          description={
            gone()
              ? tr("link.device.codeGoneDescription")
              : errorMessage(request.error)
          }
        >
          <Show when={!gone()} fallback={props.again}>
            <Button
              variant="outline"
              size="lg"
              class="w-full"
              onClick={() => void request.refetch()}
            >
              <Icon icon={RefreshCw} />
              {tr("link.device.retry")}
            </Button>
          </Show>
        </props.Frame>
      </Match>
      <Match when={request.data}>
        {(device) => (
          <props.Frame
            title={tr("link.device.title")}
            description={trRich("link.device.wants", {
              name: (
                <span class="text-foreground font-medium">
                  {context().user.displayName ?? context().user.username}
                </span>
              ),
            })}
          >
            <ApprovalForm
              device={device()}
              profiles={profiles.isSuccess ? profiles.data.profiles : []}
              pending={approve.isPending}
              onProfile={setChosen}
              onApprove={(approval) => approve.mutate(approval)}
            />
          </props.Frame>
        )}
      </Match>
    </Switch>
  )
}

/**
 * The device, the profile it signs in as, whether it stays on that
 * profile, and whether it only plays. Another profile than the primary
 * one always only plays, as the server has it.
 */
function ApprovalForm(props: {
  device: DeviceRequest
  profiles: readonly ViewerProfile[]
  pending: boolean
  onProfile: (profile: ViewerProfile | null) => void
  onApprove: (approval: Approval) => void
}) {
  const [profileId, setProfileId] = createSignal<string | null>(null)
  // Null follows what the profile and the device suggest.
  const [pinChoice, setPinChoice] = createSignal<boolean | null>(null)
  const [playbackChoice, setPlaybackChoice] = createSignal<boolean | null>(null)
  const primary = () => props.profiles.find((profile) => profile.isPrimary)
  const selected = createMemo(
    () =>
      props.profiles.find((profile) => profile.id === profileId()) ??
      primary() ??
      null,
  )
  const isPrimary = () => selected()?.isPrimary ?? true
  const watchOnly = () => DEVICE_SCOPE_PLATFORMS.includes(props.device.platform)
  const pin = () => pinChoice() ?? !isPrimary()
  const playbackOnly = () => !isPrimary() || (playbackChoice() ?? watchOnly())
  const ids = () => props.profiles.map((profile) => profile.id)
  const nameOf = (id: string) =>
    props.profiles.find((profile) => profile.id === id)?.name ?? ""

  return (
    <div class="flex flex-col gap-4">
      <DeviceCard
        name={props.device.deviceName}
        platform={props.device.platform}
        ip={props.device.ip}
      />
      <p class="text-sm">
        {trRich("link.device.codeShown", {
          code: (
            <span class="font-mono font-medium tracking-wider">
              {props.device.userCode}
            </span>
          ),
        })}
      </p>
      <SettingRows>
        <Show when={props.profiles.length > 1}>
          <SelectRow
            title={tr("link.device.profile")}
            options={ids()}
            value={selected()?.id ?? ""}
            labelOf={nameOf}
            onChange={(id) => {
              setProfileId(id)
              // A new profile brings its own suggestion.
              setPinChoice(null)
              props.onProfile(
                props.profiles.find((profile) => profile.id === id) ?? null,
              )
            }}
          />
          <SwitchRow
            title={tr("link.device.pin")}
            hint={tr("link.device.pinHint")}
            checked={pin()}
            onChange={setPinChoice}
          />
        </Show>
        <SwitchRow
          title={tr("link.device.playbackOnly")}
          hint={
            isPrimary()
              ? tr("link.device.playbackOnlyHint")
              : tr("link.device.playbackOnlyForced")
          }
          checked={playbackOnly()}
          disabled={!isPrimary()}
          onChange={setPlaybackChoice}
        />
      </SettingRows>
      <Button
        size="lg"
        disabled={props.pending}
        onClick={() =>
          props.onApprove({
            profileId: selected()?.id,
            pin: pin(),
            scope: playbackOnly() ? "device" : "full",
          })
        }
      >
        <Show when={props.pending} fallback={<Icon icon={Check} />}>
          <Spinner />
        </Show>
        {tr("link.device.approve")}
      </Button>
      <p class="text-muted-foreground text-13px leading-5">
        {tr("link.device.warning")}
      </p>
    </div>
  )
}

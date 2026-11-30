import {
  type AdminAuthSettings,
  type AuthSettingsInput,
  OidcClaimsPayload,
  type OidcInspectResult,
  type OidcSettings,
  OidcSettingsInput,
  type ProviderGroup,
} from "@matinee/contracts"
import { cn } from "@matinee/ui/lib/utils"
import { useMutation, useQuery, useQueryClient } from "@tanstack/solid-query"
import { useRouteContext } from "@tanstack/solid-router"
import { Check, ChevronDown, Copy, Play, Trash2, Undo2 } from "lucide"
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  Show,
  snapshot,
  untrack,
} from "solid-js"

import { type MessageKey, tr, translateKnown } from "@/i18n"
import { Badge } from "@/kit/badge"
import { Button } from "@/kit/button"
import { Icon } from "@/kit/icon"
import { Input } from "@/kit/input"
import { Skeleton } from "@/kit/skeleton"
import { Textarea } from "@/kit/textarea"
import { createForm, type Form } from "@/lib/form"
import { formatRelative } from "@/lib/format"
import { can } from "@/lib/permissions"
import { client, errorMessage, orpc } from "@/lib/rpc"
import { ShownError } from "@/lib/shown-error"
import { useActionFeedback } from "@/lib/use-action-feedback"

import { ProviderGroupsPicker } from "./provider-groups-picker"
import { InputField, SettingWarning, SwitchField } from "./setting-controls"
import {
  SettingNote,
  SettingRow,
  SettingRows,
  SettingsSaveBar,
  SettingsSections,
  SettingsSubsection,
} from "./settings-panel"

const TEXT_FIELDS = [
  "displayName",
  "issuerUrl",
  "clientId",
  "scopes",
  "usernameClaim",
  "nameClaim",
  "roleClaim",
  "groupsClaim",
  "policyClaim",
] as const
type TextField = (typeof TEXT_FIELDS)[number]

/**
 * The form. Text fields hold only a saved value: an empty one falls back to
 * the environment's, which shows as its placeholder.
 */
type Draft = Record<TextField, string> & {
  passwords: boolean
  /** Anyone may create an account with a password, without an invite. */
  passwordSignUp: boolean
  passkeys: boolean
  /** Anyone may create an account with a passkey, without an invite. */
  passkeySignUp: boolean
  enabled: boolean
  allowSignUp: boolean
  autoRedirect: boolean
  syncProfile: boolean
  rpInitiatedLogout: boolean
  signOutRefused: boolean
  adminGroups: string[]
  allowedGroups: string[]
  /** A new secret to save; empty keeps the current one. */
  clientSecret: string
  /** Drop the saved secret, so the environment's applies again. */
  dropSecret: boolean
}

function draftFrom({
  passwords,
  passkeys,
  oidc,
  defaults,
}: AdminAuthSettings): Draft {
  const text = (key: TextField) =>
    oidc[key] === defaults[key] ? "" : oidc[key]
  return {
    passwords: passwords.enabled,
    passwordSignUp: passwords.allowSignUp,
    passkeys: passkeys.enabled,
    passkeySignUp: passkeys.allowSignUp,
    displayName: text("displayName"),
    issuerUrl: text("issuerUrl"),
    clientId: text("clientId"),
    scopes: text("scopes"),
    usernameClaim: text("usernameClaim"),
    nameClaim: text("nameClaim"),
    roleClaim: text("roleClaim"),
    groupsClaim: text("groupsClaim"),
    policyClaim: text("policyClaim"),
    enabled: oidc.enabled,
    allowSignUp: oidc.allowSignUp,
    autoRedirect: oidc.autoRedirect,
    syncProfile: oidc.syncProfile,
    rpInitiatedLogout: oidc.rpInitiatedLogout,
    signOutRefused: oidc.signOutRefused,
    adminGroups: [...oidc.adminGroups],
    allowedGroups: [...oidc.allowedGroups],
    clientSecret: "",
    dropSecret: false,
  }
}

/** The save, checked by the contract's schema before it's sent. */
function inputFrom(draft: Draft) {
  const secret = draft.clientSecret.trim()
  return OidcSettingsInput.safeParse({
    enabled: draft.enabled,
    allowSignUp: draft.allowSignUp,
    autoRedirect: draft.autoRedirect,
    syncProfile: draft.syncProfile,
    rpInitiatedLogout: draft.rpInitiatedLogout,
    signOutRefused: draft.signOutRefused,
    displayName: draft.displayName.trim(),
    issuerUrl: draft.issuerUrl.trim(),
    clientId: draft.clientId.trim(),
    scopes: draft.scopes.trim().replace(/\s+/g, " "),
    usernameClaim: draft.usernameClaim.trim(),
    nameClaim: draft.nameClaim.trim(),
    roleClaim: draft.roleClaim.trim(),
    groupsClaim: draft.groupsClaim.trim(),
    adminGroups: draft.adminGroups,
    allowedGroups: draft.allowedGroups,
    policyClaim: draft.policyClaim.trim(),
    clientSecret: secret ? secret : draft.dropSecret ? null : undefined,
  })
}

const FIELD_NAMES = new Map<string, MessageKey>([
  ["displayName", "oidc.field.displayName"],
  ["issuerUrl", "oidc.field.issuerUrl"],
  ["clientId", "oidc.field.clientId"],
  ["scopes", "oidc.field.scopes"],
  ["usernameClaim", "oidc.field.usernameClaim"],
  ["nameClaim", "oidc.field.nameClaim"],
  ["roleClaim", "oidc.field.roleClaim"],
  ["groupsClaim", "oidc.field.groupsClaim"],
  ["adminGroups", "oidc.field.adminGroups"],
  ["allowedGroups", "oidc.field.allowedGroups"],
  ["policyClaim", "oidc.field.policyClaim"],
  ["clientSecret", "oidc.field.clientSecret"],
])

/** Why `inputFrom` rejected the draft, naming the field to check. */
function inputError(
  issue: { path: readonly PropertyKey[]; message: string } | undefined,
): Error {
  const field = FIELD_NAMES.get(String(issue?.path[0] ?? ""))
  const check = field
    ? tr("oidc.checkField", { field: tr(field) })
    : tr("oidc.checkFields")
  return new ShownError(
    issue
      ? tr("oidc.checkFieldIssue", {
          check,
          issue: translateKnown(issue.message),
        })
      : check,
  )
}

const sameList = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((item, index) => item === b[index])

const sameDraft = (a: Draft, b: Draft) => {
  const other = new Map(Object.entries(b))
  return Object.entries(a).every(([key, value]) => {
    const target = other.get(key)
    if (Array.isArray(value) && Array.isArray(target)) {
      return sameList(value, target)
    }
    return target === value
  })
}

export function AuthPanel() {
  const settings = useQuery(() => orpc.admin.auth.get.queryOptions())

  return (
    <SettingsSections>
      <Show
        when={settings.isSuccess ? settings.data : undefined}
        fallback={
          <Show
            when={settings.isError}
            fallback={<Skeleton class="h-96 rounded-xl" />}
          >
            <p class="text-muted-foreground text-sm">
              {tr("oidc.loadFailed", { error: errorMessage(settings.error) })}
            </p>
          </Show>
        }
      >
        {(data) => <OidcForm settings={data()} />}
      </Show>
    </SettingsSections>
  )
}

function OidcForm(props: { settings: AdminAuthSettings }) {
  const queryClient = useQueryClient()
  const context = useRouteContext({ from: "/_authed" })
  const providerGroups = useQuery(() => ({
    ...orpc.admin.groups.providerGroups.queryOptions(),
    enabled: can(context().user, "group.read"),
  }))
  const suggestions = () =>
    providerGroups.isSuccess ? providerGroups.data : []
  const initial = createMemo(() => draftFrom(props.settings))
  const save = useMutation(() => ({
    mutationFn: (input: AuthSettingsInput) => client.admin.auth.update(input),
  }))
  // Seeded once; the effect below brings later saved settings in.
  const form = createForm<Draft>({
    defaultValues: untrack(initial),
    onSubmit: () => {},
  })
  // Until the first edit, the form follows the saved settings, so a refetch
  // shows through.
  createEffect(
    () => initial(),
    (draft) => {
      if (!form.dirty()) form.reset(draft)
    },
    { defer: true },
  )
  const dirty = () => !sameDraft(form.values(), initial())

  const send = async () => {
    const value = snapshot(form.values())
    const parsed = inputFrom(value)
    if (!parsed.success) throw inputError(parsed.error.issues[0])
    const next = await save.mutate({
      passwords: {
        enabled: value.passwords,
        allowSignUp: value.passwordSignUp,
      },
      passkeys: {
        enabled: value.passkeys,
        allowSignUp: value.passkeySignUp,
      },
      oidc: parsed.data,
    })
    queryClient.setQueryData(orpc.admin.auth.get.queryKey(), next)
    form.reset(draftFrom(next))
    // The sign-in page and the account section read the public config.
    await queryClient.invalidateQueries({ queryKey: orpc.auth.key() })
  }

  return (
    <form class="contents" onSubmit={(event) => event.preventDefault()}>
      <PasswordsSection form={form} settings={props.settings} />
      <PasskeysSection form={form} settings={props.settings} />
      <SingleSignOnSection form={form} settings={props.settings} />
      <ProviderAccessSection
        form={form}
        defaults={props.settings.defaults}
        suggestions={suggestions()}
      />
      <AdvancedSection form={form} defaults={props.settings.defaults} />
      <OidcInspectorSection form={form} defaults={props.settings.defaults} />
      <SettingsSaveBar
        dirty={dirty()}
        onReset={() => form.reset()}
        onSave={send}
      />
    </form>
  )
}

type SectionProps = { form: Form<Draft>; settings: AdminAuthSettings }

function PasswordsSection(props: SectionProps) {
  return (
    <SettingsSubsection id="passwords" title={tr("oidc.passwords.title")}>
      <SettingRows>
        <SwitchField
          form={props.form}
          name="passwords"
          title={tr("oidc.enabled")}
          footer={
            <Show
              when={
                props.settings.passwords.enabled &&
                !props.form.values().passwords &&
                props.settings.passwordOnlyUsers > 0
              }
            >
              <SettingWarning>
                {tr("oidc.passwords.onlyUsers", {
                  count: props.settings.passwordOnlyUsers,
                })}
              </SettingWarning>
            </Show>
          }
        />
        <SwitchField
          form={props.form}
          name="passwordSignUp"
          title={tr("oidc.passwords.allowSignUp")}
          disabled={!props.form.values().passwords}
          footer={
            <SettingNote>{tr("oidc.passwords.allowSignUpHint")}</SettingNote>
          }
        />
      </SettingRows>
    </SettingsSubsection>
  )
}

function PasskeysSection(props: SectionProps) {
  return (
    <SettingsSubsection id="passkeys" title={tr("oidc.passkeys.title")}>
      <SettingRows>
        <SwitchField
          form={props.form}
          name="passkeys"
          title={tr("oidc.enabled")}
          footer={
            <Show
              when={
                props.settings.passkeys.enabled &&
                !props.form.values().passkeys &&
                (props.settings.unlinkedUsers > 0 ||
                  props.settings.passkeyOnlyUsers > 0)
              }
            >
              <SettingWarning>
                {props.settings.active && props.settings.unlinkedUsers > 0
                  ? tr("oidc.passkeys.unlinked", {
                      count: props.settings.unlinkedUsers,
                      provider: props.settings.oidc.displayName,
                    })
                  : tr("oidc.passkeys.onlyUsers", {
                      count: props.settings.passkeyOnlyUsers,
                    })}
              </SettingWarning>
            </Show>
          }
        />
        <SwitchField
          form={props.form}
          name="passkeySignUp"
          title={tr("oidc.passkeys.allowSignUp")}
          disabled={!props.form.values().passkeys}
          footer={
            <SettingNote>{tr("oidc.passkeys.allowSignUpHint")}</SettingNote>
          }
        />
      </SettingRows>
    </SettingsSubsection>
  )
}

function SingleSignOnSection(props: SectionProps) {
  const defaults = () => props.settings.defaults
  return (
    <SettingsSubsection id="single-sign-on" title={tr("oidc.title")}>
      <SettingRows>
        <SwitchField
          form={props.form}
          name="enabled"
          title={tr("oidc.enabled")}
          footer={
            <Show
              when={
                props.settings.active &&
                !props.form.values().enabled &&
                props.settings.ssoOnlyUsers > 0
              }
            >
              <SettingWarning>
                {tr("oidc.ssoOnly", {
                  count: props.settings.ssoOnlyUsers,
                  provider: props.settings.oidc.displayName,
                })}
              </SettingWarning>
            </Show>
          }
        />
        <SwitchField
          form={props.form}
          name="allowSignUp"
          title={tr("oidc.allowSignUp")}
        />
        <SwitchField
          form={props.form}
          name="autoRedirect"
          title={tr("oidc.autoRedirect")}
          footer={
            <SettingNote>{tr("oidc.autoRedirect.description")}</SettingNote>
          }
        />
        <SwitchField
          form={props.form}
          name="syncProfile"
          title={tr("oidc.syncProfile")}
          footer={
            <SettingNote>{tr("oidc.syncProfile.description")}</SettingNote>
          }
        />
        <SwitchField
          form={props.form}
          name="rpInitiatedLogout"
          title={tr("oidc.rpInitiatedLogout")}
          footer={
            <>
              <SettingNote>
                {tr("oidc.rpInitiatedLogout.description")}
              </SettingNote>
              <Show
                when={
                  props.settings.active &&
                  props.form.values().rpInitiatedLogout &&
                  !props.settings.endSessionEndpoint
                }
              >
                <SettingNote>
                  {tr("oidc.rpInitiatedLogout.noEndpoint")}
                </SettingNote>
              </Show>
            </>
          }
        />
        <InputField
          form={props.form}
          name="displayName"
          title={tr("oidc.field.displayName")}
          maxlength={64}
          placeholder={defaults().displayName}
        />
        <InputField
          form={props.form}
          name="issuerUrl"
          title={tr("oidc.field.issuerUrl")}
          footer={
            <SettingNote>
              {defaults().issuerUrl
                ? tr("oidc.issuerUrl.override")
                : tr("oidc.issuerUrl.description")}
            </SettingNote>
          }
          layout="stack"
          type="url"
          inputmode="url"
          autocomplete="off"
          spellcheck={false}
          placeholder={defaults().issuerUrl}
        />
        <InputField
          form={props.form}
          name="clientId"
          title={tr("oidc.field.clientId")}
          layout="stack"
          autocomplete="off"
          spellcheck={false}
          placeholder={defaults().clientId}
        />
        <ClientSecretRow form={props.form} settings={props.settings} />
        <CallbackRow url={props.settings.callbackUrl} />
      </SettingRows>
    </SettingsSubsection>
  )
}

/**
 * What the provider's claims say about an account's access, and whether a
 * refusal from the provider signs the account out.
 */
function ProviderAccessSection(props: {
  form: Form<Draft>
  defaults: OidcSettings
  suggestions: readonly ProviderGroup[]
}) {
  return (
    <SettingsSubsection
      id="single-sign-on-access"
      title={tr("oidc.access.title")}
    >
      <SettingRows>
        <InputField
          form={props.form}
          name="groupsClaim"
          title={tr("oidc.field.groupsClaim")}
          footer={
            <SettingNote>{tr("oidc.groupsClaim.description")}</SettingNote>
          }
          autocomplete="off"
          spellcheck={false}
          placeholder={props.defaults.groupsClaim || tr("oidc.claim.off")}
        />
        <SettingRow
          title={tr("oidc.field.adminGroups")}
          layout="stack"
          footer={
            <SettingNote>{tr("oidc.adminGroups.description")}</SettingNote>
          }
        >
          {(ids) => (
            <ProviderGroupsPicker
              id={ids.controlId}
              value={props.form.values().adminGroups}
              suggestions={props.suggestions}
              placeholder={tr("oidc.adminGroups.placeholder")}
              onChange={(next) => props.form.set("adminGroups", next)}
            />
          )}
        </SettingRow>
        <SettingRow
          title={tr("oidc.field.allowedGroups")}
          layout="stack"
          footer={
            <SettingNote>{tr("oidc.allowedGroups.description")}</SettingNote>
          }
        >
          {(ids) => (
            <ProviderGroupsPicker
              id={ids.controlId}
              value={props.form.values().allowedGroups}
              suggestions={props.suggestions}
              placeholder={tr("oidc.allowedGroups.placeholder")}
              onChange={(next) => props.form.set("allowedGroups", next)}
            />
          )}
        </SettingRow>
        <InputField
          form={props.form}
          name="policyClaim"
          title={tr("oidc.field.policyClaim")}
          footer={
            <SettingNote>{tr("oidc.policyClaim.description")}</SettingNote>
          }
          autocomplete="off"
          spellcheck={false}
          placeholder={props.defaults.policyClaim || tr("oidc.claim.off")}
        />
        <SwitchField
          form={props.form}
          name="signOutRefused"
          title={tr("oidc.signOutRefused")}
          footer={
            <SettingNote>{tr("oidc.signOutRefused.description")}</SettingNote>
          }
        />
      </SettingRows>
    </SettingsSubsection>
  )
}

function AdvancedSection(props: { form: Form<Draft>; defaults: OidcSettings }) {
  const [advanced, setAdvanced] = createSignal(false)

  return (
    <SettingsSubsection
      id="single-sign-on-advanced"
      title={tr("oidc.advanced")}
      action={
        <Button
          type="button"
          variant="outline"
          aria-expanded={advanced() ? "true" : "false"}
          aria-controls="oidc-advanced"
          onClick={() => setAdvanced(!advanced())}
        >
          {advanced() ? tr("oidc.advanced.hide") : tr("oidc.advanced.show")}
          <Icon
            icon={ChevronDown}
            class={[
              "transition-transform motion-reduce:transition-none",
              { "rotate-180": advanced() },
            ]}
          />
        </Button>
      }
    >
      <div id="oidc-advanced" hidden={!advanced()}>
        <SettingRows>
          <InputField
            form={props.form}
            name="scopes"
            title={tr("oidc.field.scopes")}
            autocomplete="off"
            spellcheck={false}
            placeholder={props.defaults.scopes}
          />
          <InputField
            form={props.form}
            name="usernameClaim"
            title={tr("oidc.field.usernameClaim")}
            autocomplete="off"
            spellcheck={false}
            placeholder={props.defaults.usernameClaim}
          />
          <InputField
            form={props.form}
            name="nameClaim"
            title={tr("oidc.field.nameClaim")}
            autocomplete="off"
            spellcheck={false}
            placeholder={props.defaults.nameClaim}
          />
          <InputField
            form={props.form}
            name="roleClaim"
            title={tr("oidc.field.roleClaim")}
            autocomplete="off"
            spellcheck={false}
            placeholder={props.defaults.roleClaim}
          />
        </SettingRows>
      </div>
    </SettingsSubsection>
  )
}

const SAMPLE_CLAIMS_JSON = JSON.stringify(
  {
    sub: "example-user-123",
    preferred_username: "alex",
    name: "Alex Rivera",
    matinee_role: "user",
    groups: ["matinee-users", "family"],
  },
  null,
  2,
)

function draftOverridesOf(draft: Draft) {
  return {
    usernameClaim: draft.usernameClaim.trim(),
    nameClaim: draft.nameClaim.trim(),
    roleClaim: draft.roleClaim.trim(),
    groupsClaim: draft.groupsClaim.trim(),
    adminGroups: draft.adminGroups,
    allowedGroups: draft.allowedGroups,
    policyClaim: draft.policyClaim.trim(),
  }
}

function OidcInspectorSection(props: {
  form: Form<Draft>
  defaults: OidcSettings
}) {
  const [open, setOpen] = createSignal(false)
  const [claimsJson, setClaimsJson] = createSignal("")
  const [parseError, setParseError] = createSignal<string | null>(null)
  const [result, setResult] = createSignal<OidcInspectResult | null>(null)

  const inspect = useMutation(() => ({
    mutationFn: (useProvided: boolean) => {
      const settings = draftOverridesOf(snapshot(props.form.values()))
      if (!useProvided) {
        return client.admin.auth.inspectOidc({ settings })
      }
      let parsed: unknown
      try {
        parsed = JSON.parse(claimsJson())
      } catch {
        throw new ShownError(tr("oidc.inspector.invalidJson"))
      }
      const checked = OidcClaimsPayload.safeParse(parsed)
      if (!checked.success) {
        throw new ShownError(tr("oidc.inspector.invalidJson"))
      }
      return client.admin.auth.inspectOidc({
        claims: checked.data,
        settings,
      })
    },
    onSuccess: (data) => {
      setParseError(null)
      setResult(data)
      if (data.source === "recent" && data.claims) {
        setClaimsJson(JSON.stringify(data.claims, null, 2))
      }
    },
    onError: (cause) => {
      setParseError(errorMessage(cause))
    },
  }))

  return (
    <SettingsSubsection
      id="single-sign-on-inspector"
      title={tr("oidc.inspector.title")}
      action={
        <Button
          type="button"
          variant="outline"
          aria-expanded={open() ? "true" : "false"}
          aria-controls="oidc-inspector"
          onClick={() => setOpen(!open())}
        >
          {open() ? tr("oidc.advanced.hide") : tr("oidc.advanced.show")}
          <Icon
            icon={ChevronDown}
            class={[
              "transition-transform motion-reduce:transition-none",
              { "rotate-180": open() },
            ]}
          />
        </Button>
      }
    >
      <div id="oidc-inspector" hidden={!open()} class="flex flex-col gap-3">
        <SettingRows>
          <SettingRow
            title={tr("oidc.inspector.claimsLabel")}
            layout="stack"
            footer={
              <SettingNote>{tr("oidc.inspector.description")}</SettingNote>
            }
          >
            {(ids) => (
              <div class="flex w-full flex-col gap-2.5">
                <div class="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={inspect.isPending}
                    onClick={() => inspect.mutate(false)}
                  >
                    {tr("oidc.inspector.useLast")}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setParseError(null)
                      setClaimsJson(SAMPLE_CLAIMS_JSON)
                    }}
                  >
                    {tr("oidc.inspector.loadExample")}
                  </Button>
                </div>
                <Textarea
                  id={ids.controlId}
                  value={claimsJson()}
                  rows={Math.min(
                    12,
                    Math.max(4, claimsJson().split("\n").length),
                  )}
                  spellcheck={false}
                  autocapitalize="none"
                  autocomplete="off"
                  class="text-13px font-mono"
                  placeholder={tr("oidc.inspector.claimsPlaceholder")}
                  onValueChange={(value) => {
                    setParseError(null)
                    setClaimsJson(value)
                  }}
                />
                <div class="flex items-center justify-between gap-2">
                  <Show when={parseError()}>
                    {(message) => (
                      <p role="alert" class="text-destructive text-xs">
                        {message()}
                      </p>
                    )}
                  </Show>
                  <Button
                    type="button"
                    size="sm"
                    class="ml-auto"
                    disabled={inspect.isPending}
                    onClick={() =>
                      inspect.mutate(claimsJson().trim().length > 0)
                    }
                  >
                    <Icon icon={Play} />
                    {inspect.isPending
                      ? tr("oidc.inspector.testing")
                      : tr("oidc.inspector.test")}
                  </Button>
                </div>
              </div>
            )}
          </SettingRow>
        </SettingRows>

        <Show when={result()}>
          {(data) => (
            <Show
              when={data().resolved}
              fallback={
                <div class="bg-foreground/[0.02] rounded-xl border p-4">
                  <p class="text-muted-foreground text-sm">
                    {tr("oidc.inspector.noRecent")}
                  </p>
                </div>
              }
            >
              {(resolved) => (
                <div class="bg-foreground/[0.02] flex flex-col gap-3 rounded-xl border p-4">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <div class="flex items-center gap-2">
                      <Badge
                        variant={resolved().allowed ? "default" : "destructive"}
                      >
                        {resolved().allowed
                          ? tr("oidc.inspector.allowed")
                          : tr("oidc.inspector.refused")}
                      </Badge>
                      <span class="text-muted-foreground text-xs">
                        {data().source === "recent" && data().capturedAt
                          ? tr("oidc.inspector.sourceRecent", {
                              when: formatRelative(data().capturedAt!),
                            })
                          : tr("oidc.inspector.sourceProvided")}
                      </span>
                    </div>
                  </div>
                  <Show when={resolved().refusedReason}>
                    {(reason) => (
                      <p class="text-destructive text-sm">
                        {translateKnown(reason())}
                      </p>
                    )}
                  </Show>
                  <dl class="grid grid-cols-1 gap-2.5 text-sm sm:grid-cols-2">
                    <div>
                      <dt class="text-muted-foreground text-xs">
                        {tr("oidc.inspector.username")}
                      </dt>
                      <dd class="font-mono">
                        {resolved().username ?? tr("oidc.inspector.none")}
                      </dd>
                    </div>
                    <div>
                      <dt class="text-muted-foreground text-xs">
                        {tr("oidc.inspector.displayName")}
                      </dt>
                      <dd>
                        {resolved().displayName ?? tr("oidc.inspector.none")}
                      </dd>
                    </div>
                    <div>
                      <dt class="text-muted-foreground text-xs">
                        {tr("oidc.inspector.role")}
                      </dt>
                      <dd>
                        {resolved().role ?? tr("oidc.inspector.roleUnchanged")}
                      </dd>
                    </div>
                    <div>
                      <dt class="text-muted-foreground text-xs">
                        {tr("oidc.inspector.groups")}
                      </dt>
                      <dd class="mt-0.5 flex flex-wrap gap-1">
                        <Show
                          when={(resolved().groups ?? []).length > 0}
                          fallback={
                            <span class="text-muted-foreground">
                              {tr("oidc.inspector.none")}
                            </span>
                          }
                        >
                          <For each={resolved().groups ?? []}>
                            {(group) => (
                              <Badge variant="secondary">{group}</Badge>
                            )}
                          </For>
                        </Show>
                      </dd>
                    </div>
                    <div>
                      <dt class="text-muted-foreground text-xs">
                        {tr("oidc.inspector.matchedGroups")}
                      </dt>
                      <dd class="mt-0.5 flex flex-wrap gap-1">
                        <Show
                          when={resolved().matchedAccessGroups.length > 0}
                          fallback={
                            <span class="text-muted-foreground">
                              {tr("oidc.inspector.none")}
                            </span>
                          }
                        >
                          <For each={resolved().matchedAccessGroups}>
                            {(group) => (
                              <Badge variant="outline">{group.name}</Badge>
                            )}
                          </For>
                        </Show>
                      </dd>
                    </div>
                    <div>
                      <dt class="text-muted-foreground text-xs">
                        {tr("oidc.inspector.policyOverride")}
                      </dt>
                      <dd>
                        <Show
                          when={resolved().policyOverride}
                          fallback={
                            <span class="text-muted-foreground">
                              {tr("oidc.inspector.none")}
                            </span>
                          }
                        >
                          {(override) => (
                            <pre class="bg-muted mt-1 overflow-x-auto rounded p-2 font-mono text-xs">
                              {JSON.stringify(override(), null, 2)}
                            </pre>
                          )}
                        </Show>
                      </dd>
                    </div>
                  </dl>
                  <Show when={data().claims}>
                    {(raw) => (
                      <div>
                        <p class="text-muted-foreground mb-1 text-xs">
                          {tr("oidc.inspector.rawClaims")}
                        </p>
                        <pre class="bg-muted max-h-48 overflow-auto rounded p-2 font-mono text-xs">
                          {JSON.stringify(raw(), null, 2)}
                        </pre>
                      </div>
                    )}
                  </Show>
                </div>
              )}
            </Show>
          )}
        </Show>
      </div>
    </SettingsSubsection>
  )
}

function ClientSecretRow(props: SectionProps) {
  const dropSecret = () => props.form.values().dropSecret
  const typed = () => props.form.values().clientSecret !== ""
  const source = () => props.settings.clientSecret.source
  const environment = () => props.settings.clientSecret.environment
  const placeholder = () => {
    const savedHere = source() === "saved" && !dropSecret()
    const fromEnvironment =
      source() === "environment" || (dropSecret() && environment())
    return savedHere
      ? tr("oidc.clientSecret.saved")
      : fromEnvironment
        ? tr("oidc.clientSecret.fromEnvironment")
        : tr("oidc.clientSecret.none")
  }
  // Remove the saved secret, or take the removal back. Typing a new one
  // replaces it anyway, so the button waits for an empty field.
  const removable = () => source() === "saved" && !typed()
  const removeLabel = () =>
    dropSecret()
      ? tr("oidc.clientSecret.keep")
      : environment()
        ? tr("oidc.clientSecret.useEnvironment")
        : tr("oidc.clientSecret.remove")

  return (
    <SettingRow
      title={tr("oidc.field.clientSecret")}
      layout="stack"
      footer={
        <Show when={dropSecret()}>
          <SettingNote>
            {environment()
              ? tr("oidc.clientSecret.environmentApplies")
              : tr("oidc.clientSecret.removed")}
          </SettingNote>
        </Show>
      }
    >
      {(ids) => (
        <div class="relative w-full">
          <Input
            id={ids.controlId}
            type="password"
            autocomplete="new-password"
            spellcheck={false}
            value={props.form.values().clientSecret}
            placeholder={placeholder()}
            class={cn(removable() && "pr-11")}
            onValueChange={(value) => {
              props.form.set("clientSecret", value)
              if (value) props.form.set("dropSecret", false)
            }}
          />
          <Show when={removable()}>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={removeLabel()}
              title={removeLabel()}
              class={cn(
                "absolute top-1/2 right-1 -translate-y-1/2",
                !dropSecret() && "text-destructive hover:text-destructive",
              )}
              onClick={() => props.form.set("dropSecret", !dropSecret())}
            >
              <Icon icon={dropSecret() ? Undo2 : Trash2} />
            </Button>
          </Show>
        </div>
      )}
    </SettingRow>
  )
}

function CallbackRow(props: { url: string }) {
  const { feedback, run } = useActionFeedback({ successDuration: 1500 })
  const copied = () => feedback().state === "success"
  return (
    <SettingRow title={tr("oidc.redirectUri")} layout="stack">
      {(ids) => (
        <>
          <Input
            id={ids.controlId}
            readonly
            value={props.url}
            class="text-13px font-mono"
            onFocus={(event) => event.currentTarget.select()}
          />
          <Button
            type="button"
            variant="outline"
            class="shrink-0"
            onClick={() =>
              void run(() => navigator.clipboard.writeText(props.url))
            }
          >
            <Icon icon={copied() ? Check : Copy} />
            {copied() ? tr("oidc.copied") : tr("oidc.copy")}
          </Button>
        </>
      )}
    </SettingRow>
  )
}

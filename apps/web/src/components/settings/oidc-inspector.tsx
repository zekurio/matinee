import { OidcClaimsPayload, type OidcInspectResult } from "@matinee/contracts"
import { useMutation } from "@tanstack/solid-query"
import { ChevronDown, Play } from "lucide"
import { createSignal, For, Show, snapshot } from "solid-js"

import { tr, translateKnown } from "@/i18n"
import { Badge } from "@/kit/badge"
import { Button } from "@/kit/button"
import { Icon } from "@/kit/icon"
import { Textarea } from "@/kit/textarea"
import { formatRelative } from "@/lib/format"
import { client, errorMessage } from "@/lib/rpc"
import { ShownError } from "@/lib/shown-error"

import {
  SettingNote,
  SettingRow,
  SettingRows,
  SettingsSubsection,
} from "./settings-panel"

export type OidcInspectorDraft = {
  usernameClaim: string
  nameClaim: string
  roleClaim: string
  groupsClaim: string
  adminGroups: string[]
  allowedGroups: string[]
  policyClaim: string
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

function draftOverridesOf(draft: OidcInspectorDraft) {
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

export function OidcInspectorSection(props: {
  draft: () => OidcInspectorDraft
}) {
  const [open, setOpen] = createSignal(false)
  const [claimsJson, setClaimsJson] = createSignal("")
  const [parseError, setParseError] = createSignal<string | null>(null)
  const [result, setResult] = createSignal<OidcInspectResult | null>(null)

  const inspect = useMutation(() => ({
    mutationFn: (useProvided: boolean) => {
      const settings = draftOverridesOf(snapshot(props.draft()))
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
                        {(() => {
                          const capturedAt = data().capturedAt
                          return data().source === "recent" && capturedAt
                            ? tr("oidc.inspector.sourceRecent", {
                                when: formatRelative(capturedAt),
                              })
                            : tr("oidc.inspector.sourceProvided")
                        })()}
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

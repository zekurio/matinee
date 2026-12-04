import {
  AUTH_ERROR_QUERY_KEY,
  type AuthConfig,
  OIDC_LINK_QUERY_KEY,
  oidcStartPath,
} from "@matinee/contracts"
import { t } from "@matinee/contracts/schema"
import { createFileRoute, redirect } from "@tanstack/solid-router"
import { Smartphone } from "lucide"
import { createEffect, createMemo, createSignal, Show } from "solid-js"

import { AuthScreen } from "@/components/auth-screen"
import { CodeSignIn } from "@/components/code-sign-in"
import { PublicLoginBackdrop } from "@/components/login-backdrop"
import { OidcLinkPage, type PendingLink } from "@/components/oidc-link-page"
import { SignInForm } from "@/components/sign-in-form"
import { tr } from "@/i18n"
import { Button } from "@/kit/button"
import { Icon } from "@/kit/icon"
import { Spinner } from "@/kit/spinner"
import { safeRedirect } from "@/lib/redirect"
import { client, orpc } from "@/lib/rpc"
import { useAuthErrorToast } from "@/lib/use-auth-error-toast"

const FlagParam = t
  .union([t.boolean(), t.number(), t.string()])
  .transform((value) => {
    if (value === false || value === 0) return false
    const text = String(value).trim().toLowerCase()
    return text !== "" && text !== "0" && text !== "false"
  })

const LoginSearch = t.object({
  redirect: t.string().optional().catch(undefined),
  [AUTH_ERROR_QUERY_KEY]: t.string().optional().catch(undefined),
  error: t.string().optional().catch(undefined),
  // Escape hatch (?local=1) to bypass OIDC auto-redirect for recovery.
  local: FlagParam.optional().catch(undefined),
  // The callback sends link=1, which the router parses as a number.
  [OIDC_LINK_QUERY_KEY]: t
    .union([t.string(), t.literal(1)])
    .optional()
    .catch(undefined),
})

/**
 * The OIDC sign-in this browser holds for linking, if any. The callback adds
 * the link param when it keeps one, but only the server knows whether it
 * exists, so a crafted link URL shows the normal login page.
 */
async function loadPendingLink(
  config: AuthConfig,
  requested: boolean,
): Promise<PendingLink | null> {
  if (!requested || !config.oidc) return null
  const pending = await client.auth.oidc.pending.get().catch(() => null)
  return pending
    ? {
        ...pending,
        provider: config.oidc,
        passkeys: config.passkeys,
        passwords: config.passwords,
      }
    : null
}

export const Route = createFileRoute("/login")({
  validateSearch: LoginSearch,
  beforeLoad: async ({ context, search }) => {
    const [{ user }, config] = await Promise.all([
      context.queryClient.ensureQueryData(orpc.auth.session.queryOptions()),
      context.queryClient.ensureQueryData(orpc.auth.config.queryOptions()),
    ])
    const pendingLink = await loadPendingLink(
      config,
      search[OIDC_LINK_QUERY_KEY] !== undefined,
    )
    // A signed-in user confirms the pending link on this page.
    if (pendingLink) return { config, pendingLink }
    if (user) throw redirect({ href: safeRedirect(search.redirect) })
    if (config.setup?.accountRequired) throw redirect({ to: "/setup" })
    return { config, pendingLink: null }
  },
  component: LoginPage,
})

function LoginPage() {
  const context = Route.useRouteContext()
  const search = Route.useSearch()
  const target = () => safeRedirect(search().redirect)
  return (
    <Show
      when={context().pendingLink}
      fallback={
        <SignInPage
          config={context().config}
          target={target()}
          authError={search()[AUTH_ERROR_QUERY_KEY]}
          error={search().error}
          local={
            search().local === true ||
            search()[OIDC_LINK_QUERY_KEY] !== undefined
          }
        />
      }
    >
      {(link) => <OidcLinkPage link={link()} redirect={target()} />}
    </Show>
  )
}

function SignInPage(props: {
  config: AuthConfig
  target: string
  authError: string | undefined
  error: string | undefined
  local: boolean
}) {
  // Once suppressed (by `?local=1`, `?error=...`, or `?auth_error=...`), stay
  // suppressed for this mount: `useAuthErrorToast` clears `auth_error` from the
  // URL right after showing it, and clearing it must not start a redirect loop.
  let suppressed = false
  const autoRedirectProvider = createMemo(() => {
    if (props.local || props.authError || props.error) {
      suppressed = true
      return null
    }
    if (suppressed) return null
    return props.config.oidc?.autoRedirect ? props.config.oidc : null
  })

  createEffect(
    () =>
      autoRedirectProvider() ? oidcStartPath("sign-in", props.target) : null,
    (href) => {
      if (href) window.location.replace(href)
    },
  )

  useAuthErrorToast(
    () => props.authError,
    () =>
      props.config.passkeys || props.config.passwords
        ? tr("auth.signIn.errorHint")
        : tr("auth.signIn.errorHintSso"),
  )

  // Signing in by a code someone approves on a device that's signed in.
  const [byCode, setByCode] = createSignal(false)

  return (
    <AuthScreen
      title={byCode() ? tr("auth.code.title") : tr("auth.signIn.title")}
      backdrop={<PublicLoginBackdrop settings={props.config.loginBackdrop} />}
    >
      <Show
        when={autoRedirectProvider()}
        fallback={
          <Show
            when={!byCode()}
            fallback={
              <CodeSignIn
                target={props.target}
                onBack={() => setByCode(false)}
              />
            }
          >
            <SignInForm config={props.config} target={props.target} />
            <Button
              variant="ghost"
              class="mt-4 w-full"
              onClick={() => setByCode(true)}
            >
              <Icon icon={Smartphone} />
              {tr("auth.code.button")}
            </Button>
          </Show>
        }
      >
        {(provider) => (
          <div class="text-muted-foreground flex items-center justify-center gap-2.5 py-4 text-sm">
            <Spinner />
            <span>
              {tr("auth.signIn.redirecting", {
                provider: provider().displayName,
              })}
            </span>
          </div>
        )}
      </Show>
    </AuthScreen>
  )
}

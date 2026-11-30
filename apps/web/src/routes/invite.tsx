import { ORPCError } from "@matinee/client"
import {
  type AuthConfig,
  InviteToken,
  OIDC_START_PATH,
  Password,
  Username,
} from "@matinee/contracts"
import { cn } from "@matinee/ui/lib/utils"
import type { JSX } from "@solidjs/web"
import { useMutation, useQuery, useQueryClient } from "@tanstack/solid-query"
import {
  createFileRoute,
  Link,
  redirect,
  useLocation,
  useNavigate,
} from "@tanstack/solid-router"
import { KeyRound, Lock, LogIn, RefreshCw } from "lucide"
import { createSignal, Match, Show, Switch } from "solid-js"

import { AuthScreen } from "@/components/auth-screen"
import { FormAlert } from "@/components/form-alert"
import { PublicLoginBackdrop } from "@/components/login-backdrop"
import { PasskeyPreflightAlert } from "@/components/passkey-preflight"
import { UsernamePasskeyForm } from "@/components/username-passkey-form"
import { tr } from "@/i18n"
import { Button, buttonVariants } from "@/kit/button"
import { Icon } from "@/kit/icon"
import { Separator } from "@/kit/separator"
import { Spinner } from "@/kit/spinner"
import { toast } from "@/kit/toast"
import { createForm } from "@/lib/form"
import { SubmitButton, TextField } from "@/lib/form-fields"
import { formatDateTime } from "@/lib/format"
import { passkeyUnavailableReason, signUpWithPasskey } from "@/lib/passkey"
import { client, errorMessage, orpc } from "@/lib/rpc"

const WIDE_BUTTON = cn(buttonVariants({ size: "lg" }), "w-full")

/**
 * Where an invite link from Settings → Users opens. The token is the URL's
 * fragment, so it never reaches the server's or a proxy's logs; the page
 * hands it to the server itself.
 */
export const Route = createFileRoute("/invite")({
  beforeLoad: async ({ context }) => {
    const [{ user }, config] = await Promise.all([
      context.queryClient.ensureQueryData(orpc.auth.session.queryOptions()),
      context.queryClient.ensureQueryData(orpc.auth.config.queryOptions()),
    ])
    if (!user && config.setup?.accountRequired) {
      throw redirect({ to: "/setup" })
    }
    // Read once: signing up puts the new user in the session, and the page
    // shouldn't turn into the signed-in one on its way to Home.
    return { config, signedInAs: user }
  },
  component: InvitePage,
})

function InvitePage() {
  const context = Route.useRouteContext()
  const hash = useLocation({ select: (location) => location.hash })
  const token = () => {
    const parsed = InviteToken.safeParse(hash())
    return parsed.success ? parsed.data : null
  }
  const hasAnyMethod = () => {
    const config = context().config
    return config.passwords || config.passkeys || config.oidc !== null
  }

  return (
    <Switch fallback={<BrokenLink />}>
      {/* Someone with an account leaves the link for whoever it's meant for. */}
      <Match when={context().signedInAs}>
        {(user) => (
          <InviteScreen
            title={tr("auth.invite.signedInTitle")}
            description={tr("auth.invite.signedInDescription", {
              username: user().username,
            })}
          >
            <Link to="/" class={WIDE_BUTTON}>
              {tr("auth.invite.continue")}
            </Link>
          </InviteScreen>
        )}
      </Match>
      <Match when={!hasAnyMethod()}>
        <InviteScreen
          title={tr("auth.invite.unusableTitle")}
          description={tr("auth.invite.noMethod")}
        >
          <SignInLink />
        </InviteScreen>
      </Match>
      <Match when={token()} keyed>
        {(value) => <InviteSignUp token={value} config={context().config} />}
      </Match>
    </Switch>
  )
}

/** The auth screen over the server's login backdrop, as the login page shows it. */
function InviteScreen(props: {
  title: string
  description?: JSX.Element
  children?: JSX.Element
}) {
  const context = Route.useRouteContext()
  return (
    <AuthScreen
      title={props.title}
      description={props.description}
      backdrop={
        <PublicLoginBackdrop settings={context().config.loginBackdrop} />
      }
    >
      {props.children}
    </AuthScreen>
  )
}

function BrokenLink() {
  return (
    <InviteScreen
      title={tr("auth.invite.brokenTitle")}
      description={tr("auth.invite.brokenDescription")}
    >
      <SignInLink />
    </InviteScreen>
  )
}

function SignInLink() {
  return (
    <Link
      to="/login"
      class={cn(buttonVariants({ variant: "outline", size: "lg" }), "w-full")}
    >
      {tr("auth.invite.toSignIn")}
    </Link>
  )
}

/** The server turned the token down: used, revoked, expired, or garbled. */
const rejected = (error: Error | null) =>
  error instanceof ORPCError &&
  (error.code === "NOT_FOUND" || error.code === "BAD_REQUEST")

function InviteSignUp(props: { token: string; config: AuthConfig }) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const passkeyBlocked = passkeyUnavailableReason() !== null
  const [localMethod, setLocalMethod] = createSignal<"password" | "passkey">(
    props.config.passwords ? "password" : "passkey",
  )
  const checkOptions = () =>
    orpc.auth.invite.check.queryOptions({ input: { token: props.token } })
  const check = useQuery(checkOptions)

  const signedUp = async (
    user: Awaited<ReturnType<typeof signUpWithPasskey>>,
  ) => {
    queryClient.setQueryData(orpc.auth.session.queryKey(), { user })
    await navigate({ to: "/", replace: true })
  }

  const onSignUpError = (error: Error) => {
    toast.error(errorMessage(error))
    return queryClient.invalidateQueries({
      queryKey: checkOptions().queryKey,
    })
  }

  const passkeySignUp = useMutation(() => ({
    mutationFn: (username: string) => signUpWithPasskey(username, props.token),
    onSuccess: signedUp,
    onError: onSignUpError,
  }))

  const passwordSignUp = useMutation(() => ({
    mutationFn: (input: { username: string; password: string }) =>
      client.auth.password.signUp({
        ...input,
        inviteToken: props.token,
      }),
    onSuccess: signedUp,
    onError: onSignUpError,
  }))

  const passwordForm = createForm({
    defaultValues: { username: "", password: "", confirmPassword: "" },
    checks: {
      username: Username,
      password: Password,
      confirmPassword: (value, values) =>
        value !== values.password ? tr("auth.password.mismatch") : undefined,
    },
    onSubmit: async (values) => {
      await passwordSignUp
        .mutate({
          username: Username.parse(values.username),
          password: Password.parse(values.password),
        })
        .catch(() => undefined)
    },
  })

  const hasLocal = () => props.config.passwords || props.config.passkeys

  return (
    <Switch>
      <Match when={check.isPending}>
        <InviteScreen title={tr("auth.invite.checking")}>
          <Spinner class="text-muted-foreground mx-auto size-6" />
        </InviteScreen>
      </Match>
      <Match when={check.isError && rejected(check.error)}>
        <BrokenLink />
      </Match>
      <Match when={check.isError}>
        <InviteScreen title={tr("auth.invite.checkFailed")}>
          <div class="flex flex-col gap-3">
            <FormAlert message={errorMessage(check.error)} />
            <Button
              variant="outline"
              size="lg"
              disabled={check.isFetching}
              onClick={() => void check.refetch()}
            >
              <Show
                when={check.isFetching}
                fallback={<Icon icon={RefreshCw} />}
              >
                <Spinner />
              </Show>
              {tr("auth.invite.retry")}
            </Button>
          </div>
        </InviteScreen>
      </Match>
      <Match when={check.data}>
        {(invite) => (
          <InviteScreen
            title={tr("auth.invite.title")}
            description={tr("auth.invite.description", {
              date: formatDateTime(invite().expiresAt),
            })}
          >
            <div class="flex flex-col gap-4">
              <Show when={props.config.passwords && props.config.passkeys}>
                <div class="grid grid-cols-2 gap-2">
                  <Button
                    type="button"
                    variant={
                      localMethod() === "password" ? "default" : "outline"
                    }
                    onClick={() => setLocalMethod("password")}
                  >
                    <Icon icon={Lock} />
                    {tr("auth.method.password")}
                  </Button>
                  <Button
                    type="button"
                    variant={
                      localMethod() === "passkey" ? "default" : "outline"
                    }
                    onClick={() => setLocalMethod("passkey")}
                  >
                    <Icon icon={KeyRound} />
                    {tr("auth.method.passkey")}
                  </Button>
                </div>
              </Show>

              <Show
                when={localMethod() === "password" && props.config.passwords}
              >
                <form
                  class="flex flex-col gap-3"
                  onSubmit={(event) => {
                    event.preventDefault()
                    void passwordForm.submit()
                  }}
                >
                  <TextField
                    form={passwordForm}
                    name="username"
                    label={tr("auth.username")}
                    autocomplete="username"
                    autocapitalize="none"
                    spellcheck={false}
                    revealEmptyOnBlur={false}
                  />
                  <TextField
                    form={passwordForm}
                    name="password"
                    type="password"
                    label={tr("auth.password")}
                    description={tr("auth.passwordHint")}
                    autocomplete="new-password"
                    revealEmptyOnBlur={false}
                  />
                  <TextField
                    form={passwordForm}
                    name="confirmPassword"
                    type="password"
                    label={tr("auth.confirmPassword")}
                    autocomplete="new-password"
                    revealEmptyOnBlur={false}
                  />
                  <SubmitButton
                    form={passwordForm}
                    size="lg"
                    pending={passwordSignUp.isPending}
                    icon={<Icon icon={Lock} />}
                  >
                    {tr("auth.signIn.createAccountPassword")}
                  </SubmitButton>
                </form>
              </Show>

              <Show
                when={
                  props.config.passkeys &&
                  (!props.config.passwords || localMethod() === "passkey")
                }
              >
                <Show when={passkeyBlocked}>
                  <PasskeyPreflightAlert
                    passwordsAvailable={props.config.passwords}
                  />
                </Show>
                <UsernamePasskeyForm
                  submitLabel={tr("auth.signIn.createAccount")}
                  onSubmit={async (username) => {
                    await passkeySignUp.mutate(username).catch(() => undefined)
                  }}
                />
              </Show>

              <Show when={props.config.oidc}>
                {(provider) => (
                  <>
                    <Show when={hasLocal()}>
                      <div class="text-muted-foreground my-1 flex items-center gap-3 text-xs">
                        <Separator class="flex-1" />
                        {tr("auth.signIn.or")}
                        <Separator class="flex-1" />
                      </div>
                    </Show>
                    {/* Form POST keeps the invite token out of URLs and access logs. */}
                    <form method="post" action={OIDC_START_PATH}>
                      <input type="hidden" name="mode" value="sign-in" />
                      <input type="hidden" name="invite" value={props.token} />
                      <input type="hidden" name="redirect" value="/" />
                      <Button
                        type="submit"
                        variant={hasLocal() ? "outline" : "default"}
                        size="lg"
                        class="w-full"
                      >
                        <Icon icon={LogIn} />
                        {tr("auth.signIn.oidc", {
                          provider: provider().displayName,
                        })}
                      </Button>
                    </form>
                  </>
                )}
              </Show>
            </div>
          </InviteScreen>
        )}
      </Match>
    </Switch>
  )
}

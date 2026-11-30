import { ORPCError } from "@matinee/client"
import { PasskeyName, Password, RecoveryToken } from "@matinee/contracts"
import { t } from "@matinee/contracts/schema"
import { cn } from "@matinee/ui/lib/utils"
import type { JSX } from "@solidjs/web"
import { useMutation, useQuery, useQueryClient } from "@tanstack/solid-query"
import {
  createFileRoute,
  Link,
  useLocation,
  useNavigate,
} from "@tanstack/solid-router"
import { KeyRound, Lock, RefreshCw } from "lucide"
import { createSignal, Match, Show, Switch } from "solid-js"

import { AuthScreen } from "@/components/auth-screen"
import { FormAlert } from "@/components/form-alert"
import { PublicLoginBackdrop } from "@/components/login-backdrop"
import { PasskeyPreflightAlert } from "@/components/passkey-preflight"
import { tr } from "@/i18n"
import { Button, buttonVariants } from "@/kit/button"
import { Icon } from "@/kit/icon"
import { Spinner } from "@/kit/spinner"
import { toast } from "@/kit/toast"
import { createForm } from "@/lib/form"
import { SubmitButton, TextField } from "@/lib/form-fields"
import { formatDateTime } from "@/lib/format"
import { passkeyUnavailableReason, recoverWithPasskey } from "@/lib/passkey"
import { client, errorMessage, orpc } from "@/lib/rpc"

const RecoverSearch = t.object({
  token: t.string().optional().catch(undefined),
})

export const Route = createFileRoute("/recover")({
  validateSearch: RecoverSearch,
  beforeLoad: async ({ context }) => {
    const config = await context.queryClient.ensureQueryData(
      orpc.auth.config.queryOptions(),
    )
    return { config }
  },
  component: RecoverPage,
})

function RecoverPage() {
  const search = Route.useSearch()
  const hash = useLocation({ select: (location) => location.hash })
  const token = () => {
    const raw = search().token ?? hash()
    const parsed = RecoveryToken.safeParse(raw)
    return parsed.success ? parsed.data : null
  }

  return (
    <Switch fallback={<BrokenRecoveryLink />}>
      <Match when={token()} keyed>
        {(value) => <RecoverAccount token={value} />}
      </Match>
    </Switch>
  )
}

function RecoverScreen(props: {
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

function BrokenRecoveryLink() {
  return (
    <RecoverScreen
      title={tr("auth.recover.brokenTitle")}
      description={tr("auth.recover.brokenDescription")}
    >
      <SignInLink />
    </RecoverScreen>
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

const rejected = (error: Error | null) =>
  error instanceof ORPCError &&
  (error.code === "NOT_FOUND" || error.code === "BAD_REQUEST")

function RecoverAccount(props: { token: string }) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const checkOptions = () =>
    orpc.auth.recovery.check.queryOptions({ input: { token: props.token } })
  const check = useQuery(checkOptions)

  const done = async (
    user: Awaited<ReturnType<typeof client.auth.recovery.complete>>,
  ) => {
    queryClient.setQueryData(orpc.auth.session.queryKey(), { user })
    toast.success(tr("auth.recover.succeeded"))
    await navigate({ to: "/", replace: true })
  }

  const onError = (error: Error) => {
    toast.error(errorMessage(error))
    return queryClient.invalidateQueries({
      queryKey: checkOptions().queryKey,
    })
  }

  return (
    <Switch>
      <Match when={check.isPending}>
        <RecoverScreen title={tr("auth.recover.checking")}>
          <Spinner class="text-muted-foreground mx-auto size-6" />
        </RecoverScreen>
      </Match>
      <Match when={check.isError && rejected(check.error)}>
        <BrokenRecoveryLink />
      </Match>
      <Match when={check.isError}>
        <RecoverScreen title={tr("auth.recover.checkFailed")}>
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
        </RecoverScreen>
      </Match>
      <Match when={check.data}>
        {(info) => (
          <RecoverForm
            token={props.token}
            username={info().username}
            displayName={info().displayName}
            expiresAt={info().expiresAt}
            passwords={info().passwords}
            passkeys={info().passkeys}
            onSuccess={done}
            onError={onError}
          />
        )}
      </Match>
    </Switch>
  )
}

function RecoverForm(props: {
  token: string
  username: string
  displayName: string | null
  expiresAt: Date
  passwords: boolean
  passkeys: boolean
  onSuccess: (
    user: Awaited<ReturnType<typeof client.auth.recovery.complete>>,
  ) => void | Promise<void>
  onError: (error: Error) => void | Promise<void>
}) {
  const passkeyBlocked = passkeyUnavailableReason() !== null
  const [method, setMethod] = createSignal<"password" | "passkey">(
    props.passwords ? "password" : "passkey",
  )

  const completePassword = useMutation(() => ({
    mutationFn: (password: string) =>
      client.auth.recovery.complete({
        token: props.token,
        method: "set-password",
        password,
      }),
    onSuccess: props.onSuccess,
    onError: props.onError,
  }))

  const completePasskey = useMutation(() => ({
    mutationFn: (name: string | null) => recoverWithPasskey(props.token, name),
    onSuccess: props.onSuccess,
    onError: props.onError,
  }))

  const passwordForm = createForm({
    defaultValues: { password: "", confirmPassword: "" },
    checks: {
      password: Password,
      confirmPassword: (value, values) =>
        value !== values.password ? tr("auth.password.mismatch") : undefined,
    },
    onSubmit: async (values) => {
      await completePassword
        .mutate(Password.parse(values.password))
        .catch(() => undefined)
    },
  })

  const passkeyForm = createForm({
    defaultValues: { passkeyName: "" },
    checks: {
      passkeyName: (value) =>
        PasskeyName.safeParse(value).error?.issues[0]?.message,
    },
    onSubmit: async (values) => {
      await completePasskey
        .mutate(PasskeyName.parse(values.passkeyName) || null)
        .catch(() => undefined)
    },
  })

  const name = () => props.displayName ?? props.username

  return (
    <RecoverScreen
      title={tr("auth.recover.title", { name: name() })}
      description={tr("auth.recover.description", {
        username: props.username,
        date: formatDateTime(props.expiresAt),
      })}
    >
      <Show
        when={props.passwords || props.passkeys}
        fallback={
          <div class="flex flex-col gap-3">
            <FormAlert message={tr("auth.recover.noMethod")} />
            <SignInLink />
          </div>
        }
      >
        <div class="flex flex-col gap-4">
          <Show when={props.passwords && props.passkeys}>
            <div class="grid grid-cols-2 gap-2">
              <Button
                type="button"
                variant={method() === "password" ? "default" : "outline"}
                onClick={() => setMethod("password")}
              >
                <Icon icon={Lock} />
                {tr("auth.method.password")}
              </Button>
              <Button
                type="button"
                variant={method() === "passkey" ? "default" : "outline"}
                onClick={() => setMethod("passkey")}
              >
                <Icon icon={KeyRound} />
                {tr("auth.method.passkey")}
              </Button>
            </div>
          </Show>

          <Show
            when={method() === "password" && props.passwords}
            fallback={
              <form
                class="flex flex-col gap-4"
                onSubmit={(event) => {
                  event.preventDefault()
                  void passkeyForm.submit()
                }}
              >
                <Show when={passkeyBlocked}>
                  <PasskeyPreflightAlert passwordsAvailable={props.passwords} />
                </Show>
                <TextField
                  form={passkeyForm}
                  name="passkeyName"
                  label={tr("auth.recover.passkeyName")}
                  placeholder={tr("auth.recover.passkeyNamePlaceholder")}
                  maxlength={64}
                />
                <SubmitButton
                  form={passkeyForm}
                  size="lg"
                  disabled={passkeyBlocked}
                  pending={completePasskey.isPending}
                  icon={<Icon icon={KeyRound} />}
                >
                  {tr("auth.recover.submitPasskey")}
                </SubmitButton>
              </form>
            }
          >
            <form
              class="flex flex-col gap-4"
              onSubmit={(event) => {
                event.preventDefault()
                void passwordForm.submit()
              }}
            >
              <TextField
                form={passwordForm}
                name="password"
                type="password"
                label={tr("auth.recover.newPassword")}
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
                pending={completePassword.isPending}
                icon={<Icon icon={Lock} />}
              >
                {tr("auth.recover.submitPassword")}
              </SubmitButton>
            </form>
          </Show>
        </div>
      </Show>
    </RecoverScreen>
  )
}

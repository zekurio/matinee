import {
  AUTH_ERROR_QUERY_KEY,
  oidcStartPath,
  Password,
  Username,
} from "@matinee/contracts"
import { t } from "@matinee/contracts/schema"
import { useMutation, useQueryClient } from "@tanstack/solid-query"
import {
  createFileRoute,
  redirect,
  useNavigate,
  useRouter,
} from "@tanstack/solid-router"
import { KeyRound, Lock, LogIn } from "lucide"
import { createSignal, Match, Show, Switch } from "solid-js"

import { AuthScreen } from "@/components/auth-screen"
import { FormAlert } from "@/components/form-alert"
import { PasskeyPreflightAlert } from "@/components/passkey-preflight"
import { SetupSteps, type SetupStep } from "@/components/setup-steps"
import { UsernamePasskeyForm } from "@/components/username-passkey-form"
import { tr } from "@/i18n"
import { Button, buttonVariants } from "@/kit/button"
import { Icon } from "@/kit/icon"
import { toast } from "@/kit/toast"
import { createForm } from "@/lib/form"
import { SubmitButton, TextField } from "@/lib/form-fields"
import { passkeyUnavailableReason, signUpWithPasskey } from "@/lib/passkey"
import { can } from "@/lib/permissions"
import { client, errorMessage, orpc } from "@/lib/rpc"
import { useAuthErrorToast } from "@/lib/use-auth-error-toast"

const SetupSearch = t.object({
  [AUTH_ERROR_QUERY_KEY]: t.string().optional().catch(undefined),
})

export const Route = createFileRoute("/setup")({
  validateSearch: SetupSearch,
  beforeLoad: async ({ context }) => {
    // Always ask the server: setup moves on the moment the first account
    // exists, and ends when the admin finishes it.
    const config = await context.queryClient.fetchQuery(
      orpc.auth.config.queryOptions({ staleTime: 0 }),
    )
    const { setup } = config
    if (!setup) throw redirect({ to: "/" })
    if (setup.accountRequired) return { config, setup }
    // The rest of setup is the admin's.
    const { user } = await context.queryClient.ensureQueryData(
      orpc.auth.session.queryOptions(),
    )
    if (!user) throw redirect({ to: "/login", search: { redirect: "/setup" } })
    if (!can(user, "serverSetup.update")) throw redirect({ to: "/" })
    return { config, setup }
  },
  loader: async ({ context }): Promise<{ steps: SetupStep[] }> => {
    if (context.setup.accountRequired) return { steps: [] }
    const [transcoding, libraries] = await Promise.all([
      context.queryClient.ensureQueryData(
        orpc.admin.transcoding.get.queryOptions(),
      ),
      context.queryClient.ensureQueryData(orpc.libraries.list.queryOptions()),
    ])
    // Skip what the server's configuration or an earlier visit covered.
    const steps: SetupStep[] = []
    if (!transcoding.environment.includes("hardwareAcceleration")) {
      steps.push("transcoding")
    }
    if (libraries.length === 0) steps.push("libraries")
    steps.push("done")
    return { steps }
  },
  component: SetupPage,
})

function SetupPage() {
  const context = Route.useRouteContext()
  const data = Route.useLoaderData()
  const search = Route.useSearch()
  const setup = () => context().setup
  const config = () => context().config
  const [unlocked, setUnlocked] = createSignal(() => !setup().tokenRequired)
  useAuthErrorToast(() => search()[AUTH_ERROR_QUERY_KEY])

  const provider = () => config().oidc?.displayName ?? null

  return (
    <Switch>
      <Match when={!setup().accountRequired}>
        <SetupSteps steps={data().steps} />
      </Match>
      <Match when={setup().mode === null}>
        <AuthScreen title={tr("auth.setup.title")}>
          <FormAlert
            message={tr("auth.setup.noMethod")}
            hint={tr("auth.setup.noMethodHint")}
          />
        </AuthScreen>
      </Match>
      <Match when={setup().mode === "oidc" && provider()}>
        {(name) => (
          <AuthScreen
            title={tr("auth.setup.title")}
            description={tr("auth.setup.oidc", { provider: name() })}
          >
            <a
              href={oidcStartPath("sign-in", "/setup")}
              class={buttonVariants({ size: "lg" })}
            >
              <Icon icon={LogIn} />
              {tr("auth.setup.adminOidc", { provider: name() })}
            </a>
          </AuthScreen>
        )}
      </Match>
      <Match when={true}>
        <AuthScreen
          title={tr("auth.setup.title")}
          description={
            unlocked()
              ? tr("auth.setup.createAdmin")
              : tr("auth.setup.enterToken")
          }
        >
          <Show
            when={unlocked()}
            fallback={<SetupToken onUnlocked={() => setUnlocked(true)} />}
          >
            <CreateAdmin
              passwords={config().passwords}
              passkeys={config().passkeys}
            />
          </Show>
        </AuthScreen>
      </Match>
    </Switch>
  )
}

function SetupToken(props: { onUnlocked: () => void }) {
  const unlock = useMutation(() => ({
    mutationFn: (value: string) => client.auth.unlockSetup({ token: value }),
    onSuccess: () => props.onUnlocked(),
    onError: (error) => toast.error(errorMessage(error)),
  }))
  const form = createForm({
    defaultValues: { token: "" },
    // An empty token isn't sent, and isn't flagged either.
    onSubmit: async ({ token }) => {
      const value = token.trim()
      if (value) await unlock.mutate(value).catch(() => undefined)
    },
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
        name="token"
        id="setup-token"
        label={tr("auth.setup.token")}
        description={tr("auth.setup.tokenHint")}
        autocomplete="off"
        spellcheck={false}
        class="font-mono"
      />
      <SubmitButton form={form} size="lg" pending={unlock.isPending}>
        {tr("auth.setup.continue")}
      </SubmitButton>
    </form>
  )
}

function CreateAdmin(props: { passwords: boolean; passkeys: boolean }) {
  const router = useRouter()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const passkeyBlocked = passkeyUnavailableReason() !== null
  const [method, setMethod] = createSignal<"password" | "passkey">(
    props.passwords ? "password" : "passkey",
  )

  const created = async (
    user: Awaited<ReturnType<typeof signUpWithPasskey>>,
  ) => {
    queryClient.setQueryData(orpc.auth.session.queryKey(), { user })
    await queryClient.invalidateQueries({ queryKey: orpc.auth.config.key() })
    // The same page goes on with the steps after the account.
    await navigate({ to: "/setup" })
    await router.invalidate()
  }

  const passkeySignUp = useMutation(() => ({
    mutationFn: (username: string) => signUpWithPasskey(username),
    onSuccess: created,
    onError: (error) => toast.error(errorMessage(error)),
  }))

  const passwordSignUp = useMutation(() => ({
    mutationFn: (input: { username: string; password: string }) =>
      client.auth.setup.password(input),
    onSuccess: created,
    onError: (error) => toast.error(errorMessage(error)),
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

  return (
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

      <Show when={method() === "passkey" && passkeyBlocked}>
        <PasskeyPreflightAlert passwordsAvailable={props.passwords} />
      </Show>

      <Show
        when={method() === "password" && props.passwords}
        fallback={
          <UsernamePasskeyForm
            submitLabel={tr("auth.setup.adminPasskey")}
            onSubmit={async (username) => {
              await passkeySignUp.mutate(username).catch(() => undefined)
            }}
          />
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
            {tr("auth.setup.adminPassword")}
          </SubmitButton>
        </form>
      </Show>
    </div>
  )
}

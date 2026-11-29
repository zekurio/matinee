import {
  type AuthConfig,
  oidcStartPath,
  Password,
  PasswordAttempt,
  Username,
} from "@matinee/contracts"
import { t } from "@matinee/contracts/schema"
import { useMutation, useQueryClient } from "@tanstack/solid-query"
import { useNavigate } from "@tanstack/solid-router"
import { KeyRound, Lock, LogIn } from "lucide"
import { createSignal, Show } from "solid-js"

import { tr } from "@/i18n"
import { Button, buttonVariants } from "@/kit/button"
import { Icon } from "@/kit/icon"
import { Separator } from "@/kit/separator"
import { Spinner } from "@/kit/spinner"
import { toast } from "@/kit/toast"
import { createForm } from "@/lib/form"
import { SubmitButton, TextField } from "@/lib/form-fields"
import {
  passkeyUnavailableReason,
  signInWithPasskey,
  signUpWithPasskey,
} from "@/lib/passkey"
import { client, errorMessage, orpc } from "@/lib/rpc"

import { FormAlert } from "./form-alert"
import { PasskeyPreflightAlert } from "./passkey-preflight"
import { UsernamePasskeyForm } from "./username-passkey-form"

const SignInUsername = t.string().trim().min(1, "Enter your username.").max(64)

/** The ways in the server offers. Signing in continues to `target`. */
export function SignInForm(props: { config: AuthConfig; target: string }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const passkeyBlocked = passkeyUnavailableReason() !== null
  const [signUpMode, setSignUpMode] = createSignal<"password" | "passkey">(
    props.config.openRegistration ? "password" : "passkey",
  )

  const signedIn = async (
    user: Awaited<ReturnType<typeof signInWithPasskey>>,
  ) => {
    queryClient.setQueryData(orpc.auth.session.queryKey(), { user })
    await navigate({ href: props.target })
  }

  const passwordSignIn = useMutation(() => ({
    mutationFn: (input: { username: string; password: string }) =>
      client.auth.password.signIn(input),
    onSuccess: signedIn,
    onError: (error) => toast.error(errorMessage(error)),
  }))

  const passkey = useMutation(() => ({
    mutationFn: signInWithPasskey,
    onSuccess: signedIn,
    onError: (error) => toast.error(errorMessage(error)),
  }))

  const passkeySignUp = useMutation(() => ({
    mutationFn: (username: string) => signUpWithPasskey(username),
    onSuccess: signedIn,
    onError: (error) => toast.error(errorMessage(error)),
  }))

  const passwordSignUp = useMutation(() => ({
    mutationFn: (input: { username: string; password: string }) =>
      client.auth.password.signUp(input),
    onSuccess: signedIn,
    onError: (error) => toast.error(errorMessage(error)),
  }))

  const signInForm = createForm({
    defaultValues: { username: "", password: "" },
    checks: { username: SignInUsername, password: PasswordAttempt },
    onSubmit: async (values) => {
      await passwordSignIn
        .mutate({
          username: SignInUsername.parse(values.username),
          password: PasswordAttempt.parse(values.password),
        })
        .catch(() => undefined)
    },
  })

  const signUpForm = createForm({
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

  const hasSignUp = () =>
    props.config.openRegistration || props.config.passkeySignUp

  return (
    <div class="flex flex-col gap-3">
      <Show when={props.config.passwords}>
        <form
          class="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault()
            void signInForm.submit()
          }}
        >
          <TextField
            form={signInForm}
            name="username"
            label={tr("auth.username")}
            autocomplete="username"
            autocapitalize="none"
            spellcheck={false}
            revealEmptyOnBlur={false}
          />
          <TextField
            form={signInForm}
            name="password"
            type="password"
            label={tr("auth.password")}
            autocomplete="current-password"
            revealEmptyOnBlur={false}
          />
          <SubmitButton
            form={signInForm}
            size="lg"
            pending={passwordSignIn.isPending}
            icon={<Icon icon={Lock} />}
          >
            {tr("auth.signIn.password")}
          </SubmitButton>
        </form>
      </Show>

      <Show
        when={
          props.config.passkeys && (props.config.passwords || props.config.oidc)
        }
      >
        <Show when={props.config.passwords}>
          <div class="text-muted-foreground my-1 flex items-center gap-3 text-xs">
            <Separator class="flex-1" />
            {tr("auth.signIn.or")}
            <Separator class="flex-1" />
          </div>
        </Show>
      </Show>

      <Show when={props.config.passkeys}>
        <Show when={passkeyBlocked}>
          <PasskeyPreflightAlert passwordsAvailable={props.config.passwords} />
        </Show>
        <Button
          variant={props.config.passwords ? "outline" : "default"}
          size="lg"
          disabled={passkey.isPending || passkeyBlocked}
          onClick={() => {
            void passkey.mutate()
          }}
        >
          <Show when={passkey.isPending} fallback={<Icon icon={KeyRound} />}>
            <Spinner />
          </Show>
          {tr("auth.signIn.passkey")}
        </Button>
      </Show>

      <Show when={props.config.oidc}>
        {(provider) => (
          <>
            <Show when={props.config.passwords && !props.config.passkeys}>
              <div class="text-muted-foreground my-1 flex items-center gap-3 text-xs">
                <Separator class="flex-1" />
                {tr("auth.signIn.or")}
                <Separator class="flex-1" />
              </div>
            </Show>
            <a
              href={oidcStartPath("sign-in", props.target)}
              class={buttonVariants({
                variant:
                  props.config.passwords || props.config.passkeys
                    ? "outline"
                    : "default",
                size: "lg",
              })}
            >
              <Icon icon={LogIn} />
              {tr("auth.signIn.oidc", { provider: provider().displayName })}
            </a>
          </>
        )}
      </Show>

      <Show
        when={
          !props.config.passwords &&
          !props.config.passkeys &&
          !props.config.oidc
        }
      >
        <FormAlert message={tr("auth.signIn.noMethod")} />
      </Show>

      <Show when={hasSignUp()}>
        <div class="text-muted-foreground my-4 flex items-center gap-3 text-xs">
          <Separator class="flex-1" />
          {tr("auth.signIn.newHere")}
          <Separator class="flex-1" />
        </div>
        <Show
          when={props.config.openRegistration && props.config.passkeySignUp}
        >
          <div class="grid grid-cols-2 gap-2">
            <Button
              type="button"
              variant={signUpMode() === "password" ? "default" : "outline"}
              onClick={() => setSignUpMode("password")}
            >
              <Icon icon={Lock} />
              {tr("auth.method.password")}
            </Button>
            <Button
              type="button"
              variant={signUpMode() === "passkey" ? "default" : "outline"}
              onClick={() => setSignUpMode("passkey")}
            >
              <Icon icon={KeyRound} />
              {tr("auth.method.passkey")}
            </Button>
          </div>
        </Show>
        <Show
          when={signUpMode() === "password" && props.config.openRegistration}
          fallback={
            <UsernamePasskeyForm
              submitLabel={tr("auth.signIn.createAccount")}
              onSubmit={async (username) => {
                await passkeySignUp.mutate(username).catch(() => undefined)
              }}
            />
          }
        >
          <form
            class="flex flex-col gap-3"
            onSubmit={(event) => {
              event.preventDefault()
              void signUpForm.submit()
            }}
          >
            <TextField
              form={signUpForm}
              name="username"
              label={tr("auth.username")}
              autocomplete="username"
              autocapitalize="none"
              spellcheck={false}
              revealEmptyOnBlur={false}
            />
            <TextField
              form={signUpForm}
              name="password"
              type="password"
              label={tr("auth.password")}
              description={tr("auth.passwordHint")}
              autocomplete="new-password"
              revealEmptyOnBlur={false}
            />
            <TextField
              form={signUpForm}
              name="confirmPassword"
              type="password"
              label={tr("auth.confirmPassword")}
              autocomplete="new-password"
              revealEmptyOnBlur={false}
            />
            <SubmitButton
              form={signUpForm}
              size="lg"
              pending={passwordSignUp.isPending}
              icon={<Icon icon={Lock} />}
            >
              {tr("auth.signIn.createAccountPassword")}
            </SubmitButton>
          </form>
        </Show>
      </Show>
    </div>
  )
}

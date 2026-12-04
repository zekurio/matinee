import { ORPCError } from "@matinee/client"
import type { DeviceCode } from "@matinee/contracts"
import { useQueryClient } from "@tanstack/solid-query"
import { useNavigate } from "@tanstack/solid-router"
import { ArrowLeft, RotateCw } from "lucide"
import { createSignal, Match, onSettled, Switch } from "solid-js"

import { tr } from "@/i18n"
import { trRich } from "@/i18n/solid"
import { Button } from "@/kit/button"
import { Icon } from "@/kit/icon"
import { Spinner } from "@/kit/spinner"
import { browserName } from "@/lib/client-name"
import { client, errorMessage, orpc } from "@/lib/rpc"
import { clearProfile } from "@/stores/profile"

/** The longest wait between polls once the server or the line struggles, in s. */
const MAX_POLL_SECONDS = 30

type CodeState =
  | { kind: "starting" }
  | { kind: "waiting"; code: DeviceCode }
  | { kind: "expired" }
  | { kind: "failed"; reason: string }

/**
 * Signs this browser in by a code someone approves at `/link` on a device
 * that's signed in already, as a TV signs in: for a relative's laptop, or
 * a server whose only way in is a provider this browser can't reach. The
 * server sets the session cookie with the approval, so once the poll says
 * so, the browser is signed in.
 */
export function CodeSignIn(props: { target: string; onBack: () => void }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [state, setState] = createSignal<CodeState>({ kind: "starting" })
  let timer: ReturnType<typeof setTimeout> | undefined
  // Bumped to stop a round of polls, so an answer to an old one is dropped.
  let round = 0

  const stop = () => {
    round += 1
    clearTimeout(timer)
  }

  const poll = async (
    code: DeviceCode,
    seconds: number,
    mine: number,
    deadline: number,
  ) => {
    if (mine !== round) return
    if (Date.now() > deadline) {
      setState({ kind: "expired" })
      return
    }
    try {
      const answer = await client.auth.device.poll({
        deviceCode: code.deviceCode,
      })
      if (mine !== round) return
      if (answer.status === "approved") {
        stop()
        // The tab starts on the profile the approval named.
        clearProfile()
        queryClient.setQueryData(orpc.auth.session.queryKey(), {
          user: answer.user,
        })
        await navigate({ href: props.target })
        return
      }
      wait(code, seconds, mine, deadline)
    } catch (error) {
      if (mine !== round) return
      if (error instanceof ORPCError && error.code === "NOT_FOUND") {
        setState({ kind: "expired" })
        return
      }
      // A hiccup on the line or a busy server: ask again, more slowly.
      wait(code, Math.min(seconds * 2, MAX_POLL_SECONDS), mine, deadline)
    }
  }

  const wait = (
    code: DeviceCode,
    seconds: number,
    mine: number,
    deadline: number,
  ) => {
    timer = setTimeout(
      () => void poll(code, seconds, mine, deadline),
      seconds * 1000,
    )
  }

  const start = async () => {
    stop()
    const mine = round
    setState({ kind: "starting" })
    const name = browserName()
    try {
      const code = await client.auth.device.start({
        platform: "web",
        ...(name && { name }),
      })
      if (mine !== round) return
      setState({ kind: "waiting", code })
      wait(code, code.interval, mine, Date.now() + code.expiresIn * 1000)
    } catch (error) {
      if (mine !== round) return
      setState({ kind: "failed", reason: errorMessage(error) })
    }
  }

  onSettled(() => {
    void start()
    return stop
  })

  const waiting = () => {
    const current = state()
    return current.kind === "waiting" ? current.code : null
  }
  const failure = () => {
    const current = state()
    return current.kind === "failed" ? current.reason : null
  }

  return (
    <div class="flex flex-col gap-5">
      <Switch>
        <Match when={state().kind === "starting"}>
          <div class="flex justify-center py-6">
            <Spinner />
          </div>
        </Match>
        <Match when={waiting()}>
          {(code) => (
            <>
              <p class="text-muted-foreground text-sm leading-5">
                {trRich("auth.code.instructions", {
                  page: (
                    <span class="text-foreground font-medium break-all">
                      {code().verificationUri}
                    </span>
                  ),
                })}
              </p>
              <p
                class="text-30px bg-foreground/[0.03] rounded-xl border py-4 text-center font-mono font-semibold tracking-[0.2em]"
                aria-label={tr("auth.code.codeLabel")}
              >
                {code().userCode}
              </p>
              <p class="text-muted-foreground flex items-center justify-center gap-2 text-sm">
                <Spinner />
                {tr("auth.code.waiting")}
              </p>
            </>
          )}
        </Match>
        <Match when={state().kind === "expired" || failure() !== null}>
          <p class="text-muted-foreground text-sm leading-5">
            {failure() ?? tr("auth.code.expired")}
          </p>
          <Button variant="outline" size="lg" onClick={() => void start()}>
            <Icon icon={RotateCw} />
            {tr("auth.code.again")}
          </Button>
        </Match>
      </Switch>
      <Button
        variant="ghost"
        size="lg"
        onClick={() => {
          stop()
          props.onBack()
        }}
      >
        <Icon icon={ArrowLeft} />
        {tr("auth.code.back")}
      </Button>
    </div>
  )
}

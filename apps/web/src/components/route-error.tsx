import { cn } from "@matinee/ui/lib/utils"
import type { JSX } from "@solidjs/web"
import {
  type ErrorComponentProps,
  Link,
  useMatches,
  useRouter,
} from "@tanstack/solid-router"
import { Check, ChevronDown, Copy, RotateCw, TriangleAlert } from "lucide"
import { createEffect, createSignal, onCleanup, Show } from "solid-js"

import { Logo } from "@/components/brand"
import { tr } from "@/i18n"
import { Button, buttonVariants } from "@/kit/button"
import { Icon } from "@/kit/icon"

function formatErrorDetails(error: Error) {
  const heading = error.name && error.name !== "Error" ? error.name : "Error"
  const message = error.message || String(error)
  const stack = error.stack?.trim()
  if (stack && stack.includes(message)) {
    return { heading, body: stack }
  }
  return {
    heading,
    body: stack ? `${message}\n\n${stack}` : message,
  }
}

/**
 * Centered status frame used by route error and 404 boundaries. Renders
 * full-screen with the Matinee logo when outside the signed-in shell, and
 * sits cleanly inside the shell's main area when the shell is already active.
 */
function ErrorFrame(props: {
  icon?: JSX.Element
  title: string
  description: JSX.Element
  actions?: JSX.Element
  children?: JSX.Element
}) {
  const inShell = useMatches({
    select: (matches) =>
      matches.some((match) => match.routeId === "/_authed/_shell"),
  })

  return (
    <main
      class={cn(
        "relative isolate flex flex-col items-center justify-center px-4",
        inShell()
          ? "min-h-[60dvh] py-16"
          : "min-h-dvh pt-24 pb-[calc(3rem+8vh)]",
      )}
    >
      <Show when={!inShell()}>
        <header class="absolute top-8 left-6 sm:left-10">
          <Logo class="text-2xl" />
        </header>
      </Show>
      <div class="relative w-full max-w-md">
        <Show when={props.icon}>
          {(icon) => <div class="mb-5">{icon()}</div>}
        </Show>
        <h1 class="text-2xl font-semibold tracking-tight">{props.title}</h1>
        <p class="text-muted-foreground mt-2 text-sm leading-5">
          {props.description}
        </p>
        <Show when={props.actions}>
          <div class="mt-8 grid gap-2">{props.actions}</div>
        </Show>
        {props.children}
      </div>
    </main>
  )
}

/**
 * Shown when a route or component throws. Keeps the screen calm by default
 * while allowing self-hosters to expand and copy technical details.
 */
export function RouteError(props: ErrorComponentProps) {
  const router = useRouter()
  const [showDetails, setShowDetails] = createSignal(false)
  const [copied, setCopied] = createSignal(false)
  let copyTimer: ReturnType<typeof setTimeout> | undefined

  onCleanup(() => {
    if (copyTimer) clearTimeout(copyTimer)
  })

  createEffect(
    () => props.error,
    (error) => {
      // `reportError` logs to the console without using banned `console` calls.
      reportError(error)
    },
  )

  const details = () => formatErrorDetails(props.error)

  const retry = () => {
    props.reset()
    void router.invalidate()
  }

  const copyDetails = async () => {
    try {
      await navigator.clipboard.writeText(details().body)
      setCopied(true)
      if (copyTimer) clearTimeout(copyTimer)
      copyTimer = setTimeout(() => setCopied(false), 2000)
    } catch {
      // Clipboard may be unavailable outside secure contexts or denied.
    }
  }

  return (
    <ErrorFrame
      icon={
        <div class="border-destructive/20 bg-destructive/10 text-destructive flex size-10 items-center justify-center rounded-xl border">
          <Icon icon={TriangleAlert} class="size-5" />
        </div>
      }
      title={tr("common.error.unknown")}
      description={tr("common.error.pageDescription")}
      actions={
        <>
          <Button size="lg" onClick={retry}>
            <Icon icon={RotateCw} />
            {tr("common.error.retry")}
          </Button>
          <Link
            to="/"
            class={cn(buttonVariants({ variant: "outline", size: "lg" }))}
          >
            {tr("common.backHome")}
          </Link>
        </>
      }
    >
      <div class="border-border mt-6 border-t pt-4">
        <button
          type="button"
          class="text-muted-foreground hover:text-foreground text-13px inline-flex items-center gap-1.5 transition-colors"
          aria-expanded={showDetails() ? "true" : "false"}
          onClick={() => setShowDetails((open) => !open)}
        >
          <Icon
            icon={ChevronDown}
            class={cn(
              "size-3.5 transition-transform",
              showDetails() && "rotate-180",
            )}
          />
          {showDetails()
            ? tr("common.error.hideDetails")
            : tr("common.error.showDetails")}
        </button>
        <Show when={showDetails()}>
          <div class="bg-card mt-3 rounded-lg border p-3">
            <div class="flex items-center justify-between gap-2">
              <span class="text-foreground font-mono text-xs font-medium">
                {details().heading}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => void copyDetails()}
              >
                <Icon icon={copied() ? Check : Copy} class="size-3.5" />
                {copied()
                  ? tr("common.error.copied")
                  : tr("common.error.copyDetails")}
              </Button>
            </div>
            <pre class="text-muted-foreground mt-2 max-h-48 overflow-auto font-mono text-xs leading-5 break-words whitespace-pre-wrap">
              {details().body}
            </pre>
          </div>
        </Show>
      </div>
    </ErrorFrame>
  )
}

export function RouteNotFound() {
  return (
    <ErrorFrame
      title={tr("common.notFound.title")}
      description={tr("common.notFound.description")}
      actions={
        <Link to="/" class={cn(buttonVariants({ size: "lg" }))}>
          {tr("common.backHome")}
        </Link>
      }
    />
  )
}

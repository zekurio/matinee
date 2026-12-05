import { Link } from "@tanstack/solid-router"
import { RefreshCw } from "lucide"

import { tr } from "@/i18n"
import { Button, buttonVariants } from "@/kit/button"
import { Icon } from "@/kit/icon"

/** Full-page error state with a link back to Home. */
export function PageLoadError(props: { title?: string; message: string }) {
  return (
    <div class="pt-40 pb-24 text-center">
      <h1 class="text-2xl font-semibold tracking-tight">
        {props.title ?? tr("title.loadError")}
      </h1>
      <p class="text-muted-foreground mt-2 text-sm">{props.message}</p>
      <Link
        to="/"
        class={buttonVariants({ variant: "outline", className: "mt-6" })}
      >
        {tr("title.backHome")}
      </Link>
    </div>
  )
}

/** Inline settings/section error banner with a retry button. */
export function RetryBanner(props: {
  message: string
  retryLabel: string
  onRetry: () => void
}) {
  return (
    <div class="flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3">
      <p class="text-muted-foreground text-sm">{props.message}</p>
      <Button variant="outline" onClick={() => props.onRetry()}>
        <Icon icon={RefreshCw} />
        {props.retryLabel}
      </Button>
    </div>
  )
}

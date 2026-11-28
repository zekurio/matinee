import type { Trailer } from "@matinee/contracts"
import { Clapperboard } from "lucide"
import { Show } from "solid-js"

import { getLocale, tr } from "@/i18n"
import { buttonVariants } from "@/kit/button"
import { Icon } from "@/kit/icon"

function baseLanguage(tag: string): string {
  return tag.split("-")[0]?.toLowerCase() ?? tag
}

/**
 * The title's first trailer in the interface's language, else the
 * server's first, on YouTube in a new tab. Just the icon on phones, where
 * Play or the request takes the row.
 */
export function TrailerButton(props: { trailers: Trailer[] }) {
  const trailer = () => {
    const language = baseLanguage(getLocale())
    return (
      props.trailers.find(
        (entry) => entry.language && baseLanguage(entry.language) === language,
      ) ?? props.trailers[0]
    )
  }
  return (
    <Show when={trailer()}>
      {(shown) => (
        <a
          href={shown().url}
          target="_blank"
          rel="noopener noreferrer"
          title={tr("title.trailerHint")}
          class={buttonVariants({
            variant: "secondary",
            size: "lg",
            className:
              "border-foreground/10 bg-foreground/15 hover:bg-foreground/25 max-sm:size-11 max-sm:rounded-full max-sm:px-0",
          })}
        >
          <Icon icon={Clapperboard} class="max-sm:size-5" />
          <span class="max-sm:sr-only">{tr("title.trailer")}</span>
        </a>
      )}
    </Show>
  )
}

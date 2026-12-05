import type { Title } from "@matinee/contracts"
import { createMemo, Match, Show, Switch } from "solid-js"

import { Dialog, DialogContent } from "@/kit/dialog"

import { EpisodeMetadataLoader } from "./metadata-editor/episode-form"
import { SeasonMetadataForm } from "./metadata-editor/season-form"
import type { MetadataOwner } from "./metadata-editor/shared"
import { TitleMetadataForm } from "./metadata-editor/title-form"

export type { MetadataOwner }

/**
 * Full metadata editor for a title, season, or episode, backed by
 * `lockedFields` so refreshes respect manual admin edits.
 */
export function MetadataEditorDialog(props: {
  title: Title
  owner: MetadataOwner
  name: string
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const editorKey = createMemo(() => {
    if (!props.open) return ""
    const owner = props.owner
    if (owner.kind === "title") return `title:${props.title.id}`
    if (owner.kind === "season") {
      return `season:${props.title.id}:${owner.season}`
    }
    return `episode:${props.title.id}:${owner.season}:${owner.episode}:${owner.itemId}`
  })

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent
        showCloseButton={false}
        class="flex h-[min(56rem,calc(100dvh-2rem))] flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl"
      >
        <Show when={editorKey()} keyed>
          {(_key) => (
            <Switch>
              <Match when={props.owner.kind === "title"}>
                <TitleMetadataForm
                  title={props.title}
                  name={props.name}
                  onClose={() => props.onOpenChange(false)}
                />
              </Match>
              <Match
                when={props.owner.kind === "season" ? props.owner : undefined}
              >
                {(owner) => (
                  <SeasonMetadataForm
                    title={props.title}
                    seasonNumber={owner().season}
                    name={props.name}
                    onClose={() => props.onOpenChange(false)}
                  />
                )}
              </Match>
              <Match
                when={props.owner.kind === "episode" ? props.owner : undefined}
              >
                {(owner) => (
                  <EpisodeMetadataLoader
                    title={props.title}
                    seasonNumber={owner().season}
                    episodeNumber={owner().episode}
                    itemId={owner().itemId}
                    name={props.name}
                    onClose={() => props.onOpenChange(false)}
                  />
                )}
              </Match>
            </Switch>
          )}
        </Show>
      </DialogContent>
    </Dialog>
  )
}

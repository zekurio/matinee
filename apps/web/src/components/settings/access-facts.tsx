import {
  type AccessLevel,
  type AccessPolicy,
  areaLevels,
  type Library,
  MANAGED_AREAS,
  type ManagedArea,
  type ParentalPolicy,
  type RequestLimit,
} from "@matinee/contracts"
import { cn } from "@matinee/ui/lib/utils"
import type { JSX } from "@solidjs/web"
import {
  Download,
  Film,
  Gauge,
  Inbox,
  KeySquare,
  LibraryBig,
  MonitorPlay,
  ShieldAlert,
  ShieldCheck,
  UsersRound,
} from "lucide"
import { For, Show } from "solid-js"

import { formatBitrate } from "@/components/player-format"
import { perLocale, tr } from "@/i18n"
import { Icon, type IconNode } from "@/kit/icon"

/*
 * What an access policy allows, in the words the access panel, the group
 * editor, and a user's access dialog share.
 */

const lists = perLocale(
  (locale) => new Intl.ListFormat(locale, { type: "conjunction" }),
)

/** "Ana, Ben, and Cleo". */
export function formatList(items: readonly string[]): string {
  return lists().format(items)
}

/** The built-in group goes by the app's word for it, not its stored name. */
export function groupName(group: { name: string; everyone?: boolean }) {
  return group.everyone ? tr("access.everyone") : group.name
}

export function bitrateLimitLabel(limit: number | null): string {
  return limit === null
    ? tr("access.bitrate.none")
    : tr("access.bitrate.upTo", { rate: formatBitrate(limit) })
}

export function streamLimitLabel(limit: number | null): string {
  return limit === null
    ? tr("access.streams.none")
    : tr("access.streams.count", { count: limit })
}

/** "Main profile only", or "Up to 3 more profiles". */
export function profileLimitLabel(limit: number): string {
  return limit === 0
    ? tr("access.profiles.none")
    : tr("access.profiles.count", { count: limit })
}

/** Concise summary of active parental restrictions, or null when unrestricted. */
export function parentalFactLabel(
  parental: ParentalPolicy | null,
): string | null {
  if (!parental) return null
  const parts: string[] = []
  if (parental.maxContentRating) {
    parts.push(
      tr("access.parental.factRating", {
        rating: parental.maxContentRating.rating,
        country: parental.maxContentRating.country,
      }),
    )
  }
  if (parental.blockUnratedMovies && parental.blockUnratedShows) {
    parts.push(tr("access.parental.factUnratedAll"))
  } else if (parental.blockUnratedMovies) {
    parts.push(tr("access.parental.factUnratedMovies"))
  } else if (parental.blockUnratedShows) {
    parts.push(tr("access.parental.factUnratedShows"))
  }
  if (parental.blockedTags.length > 0) {
    parts.push(
      tr("access.parental.factBlockedTags", {
        count: parental.blockedTags.length,
      }),
    )
  }
  if (parental.allowedTags.length > 0) {
    parts.push(
      tr("access.parental.factAllowedTags", {
        count: parental.allowedTags.length,
      }),
    )
  }
  return parts.length > 0 ? parts.join(" · ") : null
}

/** "No limit", or "5 titles every 7 days". */
export function requestLimitLabel(limit: RequestLimit): string {
  if (limit === null) return tr("access.requestLimit.none")
  return tr("access.requestLimit.rate", {
    titles: tr("access.requestLimit.titles", { count: limit.titles }),
    period: tr("access.requestLimit.period", { count: limit.days }),
  })
}

/** "Requests need approval, 5 titles every 7 days", or "No requests". */
export function requestsFactLabel(
  policy: Pick<AccessPolicy, "requests" | "requestLimit">,
): string {
  const choice = policy.requests
  const requests =
    choice === "off"
      ? tr("access.requests.factOff")
      : choice === "ask"
        ? tr("access.requests.factAsk")
        : tr("access.requests.factAdd")
  if (choice === "off" || policy.requestLimit === null) return requests
  return tr("access.requests.factLimited", {
    requests,
    limit: requestLimitLabel(policy.requestLimit),
  })
}

/** An area of running the server, like "Requests" or "Users". */
export function areaLabel(area: ManagedArea): string {
  return tr(`access.area.${area}`)
}

/** What an area covers, in a line. */
export function areaHint(area: ManagedArea): string {
  return tr(`access.area.${area}.hint`)
}

/**
 * A level of an area. An area that is all or nothing says "On" for
 * `manage`, as a switch would.
 */
export function levelLabel(area: ManagedArea, level: AccessLevel): string {
  if (areaLevels(area).length === 2) {
    return level === "none" ? tr("access.level.off") : tr("access.level.on")
  }
  return tr(`access.level.${level}`)
}

/** How a policy's libraries read in a line of facts. */
type LibrariesFact = {
  label: string
  /** The picked libraries' names, for a tooltip. */
  names: string | undefined
  /** True when the policy opens no library at all. */
  empty: boolean
}

/** "All libraries", "No libraries", or how many, with their names. */
function librariesFact(
  access: AccessPolicy["libraries"],
  libraries: readonly Library[] | undefined,
): LibrariesFact {
  if (access.all) {
    return { label: tr("access.libraries.all"), names: undefined, empty: false }
  }
  // Ids of libraries that were removed since mean nothing any more.
  const picked = libraries
    ? libraries.filter((library) => access.ids.includes(library.id))
    : null
  const count = picked ? picked.length : access.ids.length
  if (count === 0) {
    return { label: tr("access.libraries.none"), names: undefined, empty: true }
  }
  return {
    label: tr("access.libraries.count", { count }),
    names: picked
      ? formatList(picked.map((library) => library.name))
      : undefined,
    empty: false,
  }
}

/** A policy's libraries in a few words, like "All libraries" or "2 libraries". */
export function librariesLabel(
  access: AccessPolicy["libraries"],
  libraries: readonly Library[] | undefined,
): string {
  return librariesFact(access, libraries).label
}

/** A fact with its glyph, sized to read in a line of them. */
export function Fact(props: {
  icon: JSX.Element
  /** The whole of it, when the text is cut short. */
  title?: string
  children: JSX.Element
}) {
  return (
    <span
      class="inline-flex max-w-full min-w-0 items-center gap-1.5 [&_svg]:size-3.5 [&_svg]:shrink-0 [&_svg]:opacity-80"
      title={props.title}
    >
      {props.icon}
      <span class="truncate">{props.children}</span>
    </span>
  )
}

/**
 * "Every permission" for an admin, or how many parts of running the
 * server a policy hands on. Null for none. The tooltip names them.
 */
function managesFact(
  policy: AccessPolicy,
  admin: boolean,
): { label: string; names: string } | null {
  if (admin) {
    return {
      label: tr("access.permissions.all"),
      names: tr("access.permissions.allHint"),
    }
  }
  const areas = MANAGED_AREAS.filter((area) => policy.manages[area] !== "none")
  if (areas.length === 0) return null
  return {
    label: tr("access.manages.count", { count: areas.length }),
    names: formatList(
      areas.map((area) =>
        tr("access.manages.area", {
          area: areaLabel(area),
          level: levelLabel(area, policy.manages[area]),
        }),
      ),
    ),
  }
}

type PolicyFactEntry = {
  id: string
  icon: IconNode
  label: string
  title?: string
  muted?: boolean
  tone?: "warning" | "accent"
}

/**
 * What a policy allows: its libraries, parental rules, bit rate limit,
 * encoding and download switches, stream limit, requests, API tokens, and
 * the parts of running the server it hands on.
 *
 * - `inline`: compact wrapping line for list rows.
 * - `pills`: discrete badges for summary cards, where long facts stay
 *   untruncated and disabled capabilities sit quieter than enabled ones.
 */
export function PolicyFacts(props: {
  policy: AccessPolicy
  /** An admin's, which has every permission whatever it says. */
  admin?: boolean
  /** Every library, for the names of those a list picks. */
  libraries: readonly Library[] | undefined
  variant?: "inline" | "pills"
  class?: string
}) {
  const items = (): PolicyFactEntry[] => {
    const library = librariesFact(props.policy.libraries, props.libraries)
    const parental = props.admin
      ? null
      : parentalFactLabel(props.policy.parental)
    const more = managesFact(props.policy, props.admin ?? false)
    const list: PolicyFactEntry[] = [
      {
        id: "libraries",
        icon: LibraryBig,
        label: library.label,
        title: library.names,
        muted: library.empty,
      },
    ]
    if (parental) {
      list.push({
        id: "parental",
        icon: ShieldAlert,
        label: parental,
        tone: "warning",
      })
    }
    list.push(
      {
        id: "bitrate",
        icon: Gauge,
        label: bitrateLimitLabel(props.policy.maxBitrate),
      },
      {
        id: "transcode",
        icon: Film,
        label: props.policy.transcode
          ? tr("access.transcode.on")
          : tr("access.transcode.off"),
        muted: !props.policy.transcode,
      },
      {
        id: "downloads",
        icon: Download,
        label: props.policy.downloads
          ? tr("access.downloads.on")
          : tr("access.downloads.off"),
        muted: !props.policy.downloads,
      },
      {
        id: "streams",
        icon: MonitorPlay,
        label: streamLimitLabel(props.policy.maxStreams),
      },
      {
        id: "requests",
        icon: Inbox,
        label: requestsFactLabel(props.policy),
        muted: props.policy.requests === "off",
      },
      {
        id: "profiles",
        icon: UsersRound,
        label: profileLimitLabel(props.policy.maxProfiles),
        muted: props.policy.maxProfiles === 0,
      },
    )
    if (props.policy.apiTokens) {
      list.push({
        id: "apiTokens",
        icon: KeySquare,
        label: tr("access.apiTokens.on"),
      })
    }
    if (more) {
      list.push({
        id: "manages",
        icon: ShieldCheck,
        label: more.label,
        title: more.names,
        tone: "accent",
      })
    }
    return list
  }

  return (
    <Show
      when={props.variant === "pills"}
      fallback={
        <p
          class={cn(
            "text-muted-foreground text-13px flex flex-wrap items-center gap-x-3.5 gap-y-0.5 leading-5",
            props.class,
          )}
        >
          <For each={items()} keyed={(item) => item.id}>
            {(item) => (
              <Fact icon={<Icon icon={item().icon} />} title={item().title}>
                {item().label}
              </Fact>
            )}
          </For>
        </p>
      }
    >
      <ul class={cn("flex flex-wrap gap-2", props.class)}>
        <For each={items()} keyed={(item) => item.id}>
          {(item) => (
            <li
              title={item().title}
              class={cn(
                "text-13px inline-flex max-w-full items-center gap-1.5 rounded-lg border px-2.5 py-1 leading-5 [&_svg]:size-3.5 [&_svg]:shrink-0",
                item().muted
                  ? "border-border/50 text-muted-foreground bg-transparent [&_svg]:opacity-70"
                  : "border-border/80 bg-foreground/[0.03] text-foreground",
                item().tone === "warning" && "[&_svg]:text-warning",
                item().tone === "accent" && "[&_svg]:text-primary",
                !item().tone &&
                  !item().muted &&
                  "[&_svg]:text-muted-foreground",
              )}
            >
              <Icon icon={item().icon} />
              <span class="min-w-0 break-words">{item().label}</span>
            </li>
          )}
        </For>
      </ul>
    </Show>
  )
}

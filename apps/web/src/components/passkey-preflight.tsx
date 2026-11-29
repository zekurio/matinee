import { TriangleAlert } from "lucide"
import { Show } from "solid-js"

import { tr } from "@/i18n"
import { Alert, AlertDescription, AlertTitle } from "@/kit/alert"
import { Icon } from "@/kit/icon"
import {
  type PasskeyUnavailableReason,
  passkeyUnavailableReason,
} from "@/lib/passkey"

function reasonCopy(
  reason: PasskeyUnavailableReason,
  passwordsAvailable: boolean,
) {
  switch (reason) {
    case "insecure-context":
      return {
        title: tr("auth.passkey.preflight.insecureTitle"),
        description: passwordsAvailable
          ? tr("auth.passkey.preflight.insecureWithPassword")
          : tr("auth.passkey.preflight.insecure"),
      }
    case "ip-host":
      return {
        title: tr("auth.passkey.preflight.ipTitle"),
        description: passwordsAvailable
          ? tr("auth.passkey.preflight.ipWithPassword")
          : tr("auth.passkey.preflight.ip"),
      }
    case "unsupported":
      return {
        title: tr("auth.passkey.preflight.unsupportedTitle"),
        description: passwordsAvailable
          ? tr("auth.passkey.preflight.unsupportedWithPassword")
          : tr("auth.passkey.preflight.unsupported"),
      }
  }
}

/**
 * Shown on auth screens when passkeys are enabled on the server, but the
 * current origin or browser cannot run WebAuthn (for example plain HTTP on a
 * LAN IP or an IP literal host).
 */
export function PasskeyPreflightAlert(props: {
  passwordsAvailable?: boolean
  class?: string
}) {
  const reason = passkeyUnavailableReason()
  return (
    <Show when={reason}>
      {(why) => {
        const copy = () => reasonCopy(why(), props.passwordsAvailable ?? false)
        return (
          <Alert class={props.class}>
            <Icon icon={TriangleAlert} class="text-warning" />
            <AlertTitle class="text-foreground">{copy().title}</AlertTitle>
            <AlertDescription>{copy().description}</AlertDescription>
          </Alert>
        )
      }}
    </Show>
  )
}

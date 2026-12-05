import type { JSX } from "@solidjs/web"
import { Show } from "solid-js"

import { tr } from "@/i18n"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/kit/alert-dialog"
import { Button } from "@/kit/button"
import { Spinner } from "@/kit/spinner"

/** Standard confirmation dialog for destructive and irreversible actions. */
export function ConfirmDialog(props: {
  open: boolean
  title: string
  description: JSX.Element
  confirmLabel: string
  cancelLabel?: string
  destructive?: boolean
  pending?: boolean
  onConfirm: () => void
  onClose: () => void
}) {
  return (
    <AlertDialog
      open={props.open}
      onOpenChange={(next) => {
        if (!next && !props.pending) props.onClose()
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{props.title}</AlertDialogTitle>
          <AlertDialogDescription>{props.description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={props.pending}>
            {props.cancelLabel ?? tr("common.cancel")}
          </AlertDialogCancel>
          <Button
            variant={props.destructive ? "destructive" : "default"}
            disabled={props.pending}
            onClick={() => props.onConfirm()}
          >
            <Show when={props.pending}>
              <Spinner />
            </Show>
            {props.confirmLabel}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

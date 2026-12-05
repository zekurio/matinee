import type { TitleKind } from "@matinee/contracts"

import { emitWebhookEvent } from "../notifications/webhooks"

type RequestSubject = {
  id: string
  name: string
  year: number | null
  kind: TitleKind
}

function titleLabel(subject: RequestSubject): string {
  return subject.year ? `${subject.name} (${subject.year})` : subject.name
}

export function notifyRequestCreated(
  subject: RequestSubject,
  actorUsername: string,
  libraryName: string,
): void {
  const label = titleLabel(subject)
  emitWebhookEvent("request.created", () => ({
    title: `New request: ${label}`,
    message: `${actorUsername} requested ${label} for ${libraryName}.`,
    timestamp: new Date().toISOString(),
    fields: [
      { name: "Title", value: label },
      { name: "Requested by", value: actorUsername },
      { name: "Library", value: libraryName },
    ],
    details: {
      requestId: subject.id,
      title: subject.name,
      year: subject.year,
      kind: subject.kind,
      libraryName,
      username: actorUsername,
    },
  }))
}

type ApprovedDetails = {
  requestId: string
  title: string
  year: number | null
  kind: TitleKind
  approvedBy: string
  libraryName?: string
  autoApproved?: boolean
}

export function notifyRequestApproved(
  subject: RequestSubject,
  actorUsername: string,
  options?: { libraryName?: string; autoApproved?: boolean },
): void {
  const label = titleLabel(subject)
  const libraryName = options?.libraryName
  const autoApproved = options?.autoApproved ?? false
  emitWebhookEvent("request.approved", () => {
    const details: ApprovedDetails = {
      requestId: subject.id,
      title: subject.name,
      year: subject.year,
      kind: subject.kind,
      approvedBy: actorUsername,
    }
    if (libraryName) details.libraryName = libraryName
    if (autoApproved) details.autoApproved = true
    return {
      title: `Request approved: ${label}`,
      message:
        autoApproved && libraryName
          ? `${label} was automatically approved for ${libraryName}.`
          : `${actorUsername} approved ${label}.`,
      timestamp: new Date().toISOString(),
      fields: [
        { name: "Title", value: label },
        ...(libraryName ? [{ name: "Library", value: libraryName }] : []),
        { name: "Approved by", value: actorUsername },
      ],
      details,
    }
  })
}

export function notifyRequestDeclined(
  subject: RequestSubject,
  actorUsername: string,
  note: string | null,
): void {
  const label = titleLabel(subject)
  emitWebhookEvent("request.declined", () => ({
    title: `Request declined: ${label}`,
    message: note
      ? `${actorUsername} declined ${label}: ${note}`
      : `${actorUsername} declined ${label}.`,
    timestamp: new Date().toISOString(),
    fields: [
      { name: "Title", value: label },
      { name: "Declined by", value: actorUsername },
      ...(note ? [{ name: "Note", value: note }] : []),
    ],
    details: {
      requestId: subject.id,
      title: subject.name,
      year: subject.year,
      kind: subject.kind,
      declinedBy: actorUsername,
      note,
    },
  }))
}

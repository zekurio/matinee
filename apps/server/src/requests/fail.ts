import { request } from "@matinee/db"
import { and, eq } from "drizzle-orm"

import { db } from "../db"
import { events } from "../realtime/events"

export async function failRequest(id: string, message: string) {
  const rows = await db
    .update(request)
    .set({
      fulfilmentState: "failed",
      fulfilmentError: message,
      updatedAt: new Date(),
    })
    .where(and(eq(request.id, id), eq(request.status, "approved")))
    .returning({ id: request.id })
  if (rows.length) events.publish("requests", undefined)
}

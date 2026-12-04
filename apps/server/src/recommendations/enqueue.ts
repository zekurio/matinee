import { events } from "../realtime/events"

/** Watch history or favorites changed for this viewing profile. */
export function queueRecommendations(profileId: string) {
  events.publish("recommendations", { profileId })
}

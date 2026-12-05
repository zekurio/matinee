import { oc } from "@orpc/contract"

import { get } from "./contract-routes"
import { t } from "./schema"

/** Server-wide capabilities a client can check without signing in. */
export const ServerFeatures = t.object({
  tmdb: t.boolean(),
  tvdb: t.boolean(),
  requests: t.boolean(),
  watchParties: t.boolean(),
  trickplay: t.boolean(),
  transcoding: t.boolean(),
})
export type ServerFeatures = t.infer<typeof ServerFeatures>

/** Public identity, version, and contract compatibility of this server. */
export const ServerInfo = t.object({
  /** Display name of this Matinee instance. */
  name: t.string(),
  /** Semantic version of the server (from root package.json). */
  version: t.string(),
  /** Major REST API version prefix (e.g. "v1"). */
  apiVersion: t.string(),
  /** Fingerprint of the OpenAPI paths and schemas for client compatibility checks. */
  contract: t.string(),
  features: ServerFeatures,
})
export type ServerInfo = t.infer<typeof ServerInfo>

export const systemContract = oc.tag("System").router({
  /** Server version, contract fingerprint, and enabled features. */
  info: get("/system/info").output(ServerInfo),
})

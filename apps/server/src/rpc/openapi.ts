import { SmartCoercionPlugin } from "@orpc/json-schema"
import { OpenAPIHandler } from "@orpc/openapi/fetch"
import { onError } from "@orpc/server"

import { env } from "../env"
import { logError, mapValidationError } from "./errors"
import {
  type OpenApiDocument,
  openapiSpec as buildOpenapiSpec,
  schemaConverters,
} from "./openapi-spec"
import { router } from "./router"

export { contractFingerprint } from "./openapi-spec"

let cachedSpec: Promise<OpenApiDocument> | null = null

export function openapiSpec(): Promise<OpenApiDocument> {
  cachedSpec ??= buildOpenapiSpec(env.PUBLIC_URL)
  return cachedSpec
}

/**
 * The REST face of the router. Query strings and multipart fields arrive as
 * text, so the coercion plugin turns them into the numbers, booleans, and
 * dates the contract asks for before validation.
 */
export const openapi = new OpenAPIHandler(router, {
  plugins: [new SmartCoercionPlugin({ schemaConverters })],
  interceptors: [onError(mapValidationError), onError(logError)],
})

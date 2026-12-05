import { SmartCoercionPlugin } from "@orpc/json-schema"
import { OpenAPIHandler } from "@orpc/openapi/fetch"
import { onError } from "@orpc/server"

import { logError, mapValidationError } from "./errors"
import { schemaConverters } from "./openapi-spec"
import { router } from "./router"

export { contractFingerprint, openapiSpec } from "./openapi-spec"

/**
 * The REST face of the router. Query strings and multipart fields arrive as
 * text, so the coercion plugin turns them into the numbers, booleans, and
 * dates the contract asks for before validation.
 */
export const openapi = new OpenAPIHandler(router, {
  plugins: [new SmartCoercionPlugin({ schemaConverters })],
  interceptors: [onError(mapValidationError), onError(logError)],
})

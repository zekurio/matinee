import { createHash } from "node:crypto"

import * as contracts from "@matinee/contracts"
import {
  contract,
  OPENAPI_PATH,
  ProcedureMeta,
  PROFILE_HEADER,
} from "@matinee/contracts"
import {
  collectCommonSchemas,
  TypeBoxToJsonSchemaConverter,
} from "@matinee/contracts/schema-json"
import { type OpenAPI, OpenAPIGenerator } from "@orpc/openapi"

import { SESSION_COOKIE } from "../auth/tokens"

export const schemaConverters = [new TypeBoxToJsonSchemaConverter()]

/**
 * Schemas kept in `components.schemas` even when only returned inside error
 * payloads (`ORPCError.data`) or referenced by clients out of band.
 */
const KEPT_SCHEMAS = new Set([
  "ApiError",
  "PlaybackRestrictedData",
  "PlaybackBusyData",
])

const HTTP_METHODS = [
  "get",
  "put",
  "post",
  "delete",
  "options",
  "head",
  "patch",
  "trace",
] as const

const SCHEMA_REF_PATTERN = /"\$ref":"#\/components\/schemas\/([^"]+)"/g
const PROFILE_PARAMETER_REF = "#/components/parameters/MatineeProfile"
const AUTH_SECURITY: OpenAPI.SecurityRequirementObject[] = [
  { bearer: [] },
  { cookie: [] },
]

function toOperationId(id: string): string {
  return id.replaceAll(/\.([a-zA-Z0-9])/g, (_, ch: string) => ch.toUpperCase())
}

function collectRefs(serialized: string, found: Set<string>): void {
  for (const match of serialized.matchAll(SCHEMA_REF_PATTERN)) {
    const name = match[1]
    if (name) found.add(name)
  }
}

export type OpenApiDocument = Awaited<ReturnType<OpenAPIGenerator["generate"]>>

function finalizeDocument(
  document: OpenApiDocument,
  authedOps: ReadonlySet<string>,
): OpenApiDocument {
  if (document.paths) {
    for (const pathItem of Object.values(document.paths)) {
      if (!pathItem) continue
      for (const method of HTTP_METHODS) {
        const operation = pathItem[method]
        if (!operation) continue
        if (operation.operationId) {
          operation.operationId = toOperationId(operation.operationId)
        }
        if (operation.responses) {
          for (const response of Object.values(operation.responses)) {
            if (
              response &&
              "content" in response &&
              response.content &&
              Object.keys(response.content).length === 0
            ) {
              delete response.content
            }
          }
        }
        if (operation.operationId && authedOps.has(operation.operationId)) {
          operation.security = AUTH_SECURITY
          const parameters = operation.parameters ?? []
          const alreadyListed = parameters.some(
            (param) => "$ref" in param && param.$ref === PROFILE_PARAMETER_REF,
          )
          if (!alreadyListed) {
            operation.parameters = [
              ...parameters,
              { $ref: PROFILE_PARAMETER_REF },
            ]
          }
        }
      }
    }
  }

  // Keep only component schemas reachable from paths or KEPT_SCHEMAS so
  // internal helper schemas do not bloat the generated document.
  const allSchemas = document.components?.schemas
  if (allSchemas) {
    const used = new Set<string>()
    if (document.paths) collectRefs(JSON.stringify(document.paths), used)
    for (const name of KEPT_SCHEMAS) {
      if (name in allSchemas) used.add(name)
    }
    const queue = [...used]
    while (queue.length > 0) {
      const name = queue.pop()
      if (!name) continue
      const schema = allSchemas[name]
      if (!schema) continue
      const nested = new Set<string>()
      collectRefs(JSON.stringify(schema), nested)
      for (const ref of nested) {
        if (!used.has(ref) && ref in allSchemas) {
          used.add(ref)
          queue.push(ref)
        }
      }
    }
    const pruned = Object.fromEntries(
      Object.entries(allSchemas)
        .filter(([name]) => used.has(name))
        .sort(([a], [b]) => a.localeCompare(b)),
    )
    document.components = {
      ...document.components,
      schemas: pruned,
    }
  }

  const version = createHash("sha256")
    .update(
      JSON.stringify({
        paths: document.paths,
        schemas: document.components?.schemas,
      }),
    )
    .digest("hex")
    .slice(0, 16)
  return { ...document, info: { ...document.info, version } }
}

const commonSchemas = {
  ...collectCommonSchemas(Object.entries(contracts)),
  ApiError: { error: "UndefinedError" as const },
}

let baseSpec: Promise<OpenApiDocument> | null = null

function generateBaseSpec(): Promise<OpenApiDocument> {
  if (!baseSpec) {
    const authedOps = new Set<string>()
    baseSpec = new OpenAPIGenerator({ schemaConverters })
      .generate(contract, {
        info: {
          title: "Matinee",
          version: "",
          description:
            "Errors answer with a JSON body of `code`, `status`, and `message`. " +
            "The message is meant for the user. `info.version` names the " +
            "contract: a hash of the paths and schemas, which the server's " +
            "health route answers with too.",
        },
        commonSchemas,
        filter: ({ contract: procedure, path }) => {
          if (
            ProcedureMeta.safeParse(procedure["~orpc"].meta).data
              ?.permission !== undefined
          ) {
            authedOps.add(toOperationId(path.join(".")))
          }
          return true
        },
        components: {
          securitySchemes: {
            bearer: {
              type: "http",
              scheme: "bearer",
              description:
                "A session token from an app sign-in, or an API token from " +
                "Settings → Account. Each operation's description names the " +
                "permission it takes. The account needs it, from its access " +
                "groups or as an admin, and an API token needs it too, or " +
                "`all`.",
            },
            cookie: { type: "apiKey", in: "cookie", name: SESSION_COOKIE },
          },
          parameters: {
            MatineeProfile: {
              name: PROFILE_HEADER,
              in: "header",
              required: false,
              description:
                "UUID of the viewing profile to act as for this request. Defaults to the account's primary profile.",
              schema: { type: "string", format: "uuid" },
            },
          },
        },
      })
      .then((document) => finalizeDocument(document, authedOps))
  }
  return baseSpec
}

/**
 * The OpenAPI document, built on first request from `@matinee/contracts`.
 * Its `info.version` is the contract's fingerprint: a hash of the paths and
 * schemas, which leaves out where the server runs, so every server of one
 * build has the same.
 */
export async function openapiSpec(
  publicUrl?: string,
): Promise<OpenApiDocument> {
  const document = await generateBaseSpec()
  if (!publicUrl) return document
  return {
    ...document,
    servers: [{ url: `${publicUrl}${OPENAPI_PATH}` }],
  }
}

/**
 * A short name for the contract this server speaks, see `HEALTH_PATH`. A
 * client generated from a document that names another one talks to
 * another version of the server, older or newer.
 */
export async function contractFingerprint(): Promise<string> {
  const document = await generateBaseSpec()
  return document.info.version
}

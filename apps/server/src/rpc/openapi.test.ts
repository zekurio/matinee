import assert from "node:assert/strict"
import { test } from "node:test"

import type { OpenAPI } from "@orpc/openapi"

import { contractFingerprint, openapiSpec } from "./openapi-spec"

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

test("OpenAPI document satisfies contract invariants", async () => {
  const doc = await openapiSpec("https://media.example.com")
  assert.ok(
    doc.info.version.length === 16,
    "contract fingerprint is 16 hex chars",
  )
  assert.equal(await contractFingerprint(), doc.info.version)
  assert.deepEqual(doc.servers, [{ url: "https://media.example.com/api/v1" }])
  assert.ok(doc.paths, "paths exist")
  assert.ok(doc.components?.schemas, "component schemas exist")

  // Reusable profile header parameter and error schema are defined.
  assert.ok(doc.components.parameters?.MatineeProfile)
  assert.ok(doc.components.schemas.ApiError)
  assert.ok(doc.components.schemas.ServerInfo)

  // No `{ not: {} }` fallback anywhere in paths or schemas.
  assert.equal(JSON.stringify(doc.paths).includes('{"not":{}}'), false)
  assert.equal(
    JSON.stringify(doc.components.schemas).includes('{"not":{}}'),
    false,
  )

  // Normalized paths exist and removed legacy routes are absent.
  const seenIds = new Set<string>()
  const seenPaths = new Set(Object.keys(doc.paths))
  assert.ok(seenPaths.has("/system/info"))
  assert.ok(seenPaths.has("/auth/app/password"))
  assert.ok(seenPaths.has("/requests"))
  assert.ok(seenPaths.has("/requests/{id}"))
  assert.ok(!seenPaths.has("/requests/ask"))
  assert.ok(!seenPaths.has("/requests/cancel"))
  assert.ok(!seenPaths.has("/media/{id}/keyframes"))
  assert.ok(!seenPaths.has("/downloads/plan"))

  // Public vs authenticated security checks.
  assert.equal(doc.paths["/system/info"]?.get?.security, undefined)
  assert.ok(
    (doc.paths["/titles/browse"]?.post?.security?.length ?? 0) > 0,
    "authenticated route declares security",
  )

  // Every operation is tagged, has a unique camelCase operationId without dots,
  // and authenticated operations declare the MatineeProfile header parameter.
  for (const [pathKey, pathItem] of Object.entries(doc.paths)) {
    if (!pathItem) continue
    for (const method of HTTP_METHODS) {
      const op: OpenAPI.OperationObject | undefined = pathItem[method]
      if (!op) continue
      assert.ok(
        op.tags && op.tags.length > 0,
        `${method.toUpperCase()} ${pathKey} must have a tag`,
      )
      assert.ok(
        op.operationId && /^[a-z][a-zA-Z0-9]*$/.test(op.operationId),
        `${method.toUpperCase()} ${pathKey} has invalid operationId: ${op.operationId}`,
      )
      assert.ok(
        !seenIds.has(op.operationId),
        `duplicate operationId: ${op.operationId}`,
      )
      seenIds.add(op.operationId)

      if (op.security && op.security.length > 0) {
        const hasProfile = (op.parameters ?? []).some(
          (param) =>
            "$ref" in param &&
            param.$ref === "#/components/parameters/MatineeProfile",
        )
        assert.ok(
          hasProfile,
          `authenticated ${method.toUpperCase()} ${pathKey} must reference MatineeProfile`,
        )
      }
    }
  }

  // Discriminator is emitted on tagged unions.
  const downloadResolution = doc.components.schemas.DownloadResolution
  assert.ok(
    downloadResolution &&
      "discriminator" in downloadResolution &&
      downloadResolution.discriminator?.propertyName === "status",
  )
  const trickplayStatus = doc.components.schemas.TrickplayStatus
  assert.ok(
    trickplayStatus &&
      "discriminator" in trickplayStatus &&
      trickplayStatus.discriminator?.propertyName === "status",
  )

  // Byte/bitrate fields carry int64 format.
  const networkSettings = doc.components.schemas.NetworkSettings
  assert.ok(networkSettings && "properties" in networkSettings)
  const uploadBitrate = networkSettings.properties?.uploadBitrate
  assert.ok(
    uploadBitrate &&
      "anyOf" in uploadBitrate &&
      uploadBitrate.anyOf?.some(
        (branch) => "format" in branch && branch.format === "int64",
      ),
  )

  const displayVideo = doc.components.schemas.DisplayVideoStream
  assert.ok(
    displayVideo &&
      "properties" in displayVideo &&
      displayVideo.properties?.dynamicRanges,
  )
})

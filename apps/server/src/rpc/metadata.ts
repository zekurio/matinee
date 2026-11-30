import type { MetadataProviderTestResult } from "@matinee/contracts"

import { log } from "../log"
import { METADATA_LANGUAGES } from "../metadata/languages"
import {
  loadMetadataSettings,
  metadataSettingsStatus,
  saveMetadataSettings,
  tmdbApiKey,
  tvdbCredentials,
} from "../metadata/settings"
import { providerList } from "../metadata/sources"
import { testTmdbKey } from "../metadata/tmdb/client"
import { testTvdbKey } from "../metadata/tvdb/client"
import { ProviderError } from "../metadata/types"
import { authed } from "./base"

function testFailure(
  provider: "tmdb" | "tvdb",
  cause: unknown,
): MetadataProviderTestResult {
  const name = provider === "tmdb" ? "TMDB" : "TheTVDB"
  log.warn(`${name} key test failed`, cause)
  if (cause instanceof ProviderError) {
    if (cause.status === 401 || cause.status === 403) {
      return {
        ok: false,
        message:
          provider === "tmdb"
            ? "TMDB rejected the API key."
            : "TheTVDB rejected the API key or PIN.",
      }
    }
    return {
      ok: false,
      message: `${name} didn't answer. Try again in a minute.`,
    }
  }
  return {
    ok: false,
    message: `${name} didn't answer. Try again in a minute.`,
  }
}

export const metadata = {
  providers: authed.metadata.providers.handler(async () => {
    await loadMetadataSettings()
    return providerList()
  }),

  languages: authed.metadata.languages.handler(() => [...METADATA_LANGUAGES]),

  settings: authed.metadata.settings.handler(() => metadataSettingsStatus()),

  updateSettings: authed.metadata.updateSettings.handler(
    async ({ context, input }) => {
      const next = await saveMetadataSettings(input)
      log.info(`Metadata provider settings saved by ${context.user.username}`)
      return next
    },
  ),

  testProvider: authed.metadata.testProvider.handler(async ({ input }) => {
    if (input.provider === "tmdb") {
      const key = input.apiKey ?? (await tmdbApiKey())
      if (!key) {
        return { ok: false, message: "Enter a TMDB API key first." }
      }
      try {
        await testTmdbKey(key)
        return { ok: true, message: "Connected to TMDB." }
      } catch (cause) {
        return testFailure("tmdb", cause)
      }
    }

    const stored = await tvdbCredentials()
    const key = input.apiKey ?? stored.apiKey
    const pin = input.pin === undefined ? stored.pin : input.pin
    if (!key) {
      return { ok: false, message: "Enter a TheTVDB API key first." }
    }
    try {
      await testTvdbKey(key, pin)
      return { ok: true, message: "Connected to TheTVDB." }
    } catch (cause) {
      return testFailure("tvdb", cause)
    }
  }),
}

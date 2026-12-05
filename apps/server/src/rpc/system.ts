import { trickplaySettings } from "../media/trickplay-settings"
import {
  loadMetadataSettings,
  hasTmdbApiKey,
  hasTvdbApiKey,
} from "../metadata/settings"
import { currentTranscoding } from "../transcode/capabilities"
import { SERVER_VERSION } from "../version"
import { pub } from "./base"
import { contractFingerprint } from "./openapi-spec"

export const system = {
  info: pub.system.info.handler(async () => {
    await loadMetadataSettings()
    const [contract, tmdb, tvdb, trickplay, transcoding] = await Promise.all([
      contractFingerprint(),
      hasTmdbApiKey(),
      hasTvdbApiKey(),
      trickplaySettings(),
      currentTranscoding().catch(() => null),
    ])
    return {
      name: "Matinee",
      version: SERVER_VERSION,
      apiVersion: "v1",
      contract,
      features: {
        tmdb,
        tvdb,
        requests: tmdb || tvdb,
        watchParties: true,
        trickplay: trickplay.enabled,
        transcoding: transcoding !== null,
      },
    }
  }),
}

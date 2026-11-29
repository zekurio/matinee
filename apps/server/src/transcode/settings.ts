import {
  type TranscodingEnvironmentField,
  TranscodingSettings,
} from "@matinee/contracts"

import { env } from "../env"
import { variableSet } from "../overrides"
import { defineSettingStore } from "../settings-store"

/*
 * How the server transcodes, as an admin set it in the app. Jellyfin's
 * defaults, with the acceleration and its devices from MATINEE_* variables.
 * Only fields that differ from those are saved, and an empty device field
 * falls back to the environment again. Settings load once and change only
 * through `saveTranscoding`, so a transcode reads them for free.
 */

const DEVICE_FIELDS = ["vaapiDevice", "qsvDevice"] as const

/** The fields a MATINEE_* variable gives a default for. */
const VARIABLES = new Map<TranscodingEnvironmentField, string>([
  ["hardwareAcceleration", "MATINEE_HARDWARE_ACCELERATION"],
  ["vaapiDevice", "MATINEE_VAAPI_DEVICE"],
  ["qsvDevice", "MATINEE_QSV_DEVICE"],
])

/** Jellyfin's EncodingOptions defaults, and what an empty device means. */
export function transcodingDefaults(): TranscodingSettings {
  return {
    hardwareAcceleration: env.MATINEE_HARDWARE_ACCELERATION ?? "none",
    vaapiDevice: env.MATINEE_VAAPI_DEVICE ?? "/dev/dri/renderD128",
    qsvDevice: env.MATINEE_QSV_DEVICE ?? "",
    enableHardwareEncoding: true,
    enableIntelLowPowerH264HwEncoder: false,
    enableIntelLowPowerHevcHwEncoder: false,
    hardwareDecodingCodecs: ["h264", "vc1"],
    enableDecodingColorDepth10Hevc: true,
    enableDecodingColorDepth10Vp9: true,
    enableDecodingColorDepth10HevcRext: false,
    enableDecodingColorDepth12HevcRext: false,
    allowHevcEncoding: false,
    allowAv1Encoding: false,
    encoderPreset: "auto",
    h264Crf: 23,
    hevcCrf: 28,
    enableTonemapping: false,
    enableVppTonemapping: false,
    enableVideoToolboxTonemapping: false,
    tonemappingAlgorithm: "bt2390",
    tonemappingMode: "auto",
    tonemappingRange: "auto",
    tonemappingDesat: 0,
    tonemappingPeak: 100,
    tonemappingParam: 0,
    vppTonemappingBrightness: 16,
    vppTonemappingContrast: 1,
    deinterlaceMethod: "yadif",
    deinterlaceDoubleRate: false,
    downMixStereoAlgorithm: "none",
    downMixAudioBoost: 2,
    enableAudioVbr: false,
    enableThrottling: false,
    throttleDelaySeconds: 180,
    enableSegmentDeletion: false,
    segmentKeepSeconds: 720,
  }
}

const store = defineSettingStore<TranscodingSettings>({
  key: "transcoding",
  label: "transcoding",
  schema: TranscodingSettings.partial(),
  defaults: transcodingDefaults,
  overridesOnly: true,
  variables: VARIABLES,
})

/** The fields the environment sets, which setup doesn't ask for again. */
export function transcodingFromEnvironment(): TranscodingEnvironmentField[] {
  return [...VARIABLES]
    .filter(([, name]) => variableSet(name))
    .map(([field]) => field)
}

/** The settings in use: saved values over the defaults. */
export function transcodingSettings(): Promise<TranscodingSettings> {
  return store.read()
}

/**
 * Save what differs from the defaults. An empty device field drops the
 * saved one, so the environment's applies.
 */
export function saveTranscoding(
  input: TranscodingSettings,
): Promise<TranscodingSettings> {
  const next: Partial<TranscodingSettings> = { ...input }
  for (const key of DEVICE_FIELDS) {
    if (!input[key]) delete next[key]
  }
  return store.save(next)
}

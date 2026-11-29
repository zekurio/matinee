import { TrickplaySettings } from "@matinee/contracts"

import { defineSettingStore } from "../settings-store"

/*
 * How the server makes trickplay images, as an admin set it. Settings load
 * once and change only through `saveTrickplay`, so a job reads them for
 * free.
 */

/**
 * Jellyfin's TrickplayOptions, but on and with keyframes only. Decoding
 * every frame of a 24-minute 1080p H.264 episode took four CPU minutes in
 * a test; its keyframes took 20 seconds, which makes a library feasible.
 * Hardware decoding is off, as in Jellyfin.
 */
const TRICKPLAY_DEFAULTS: TrickplaySettings = {
  enabled: true,
  intervalSeconds: 10,
  width: 320,
  keyframesOnly: true,
  hardwareDecoding: false,
}

const store = defineSettingStore<TrickplaySettings>({
  key: "trickplay",
  label: "trickplay",
  schema: TrickplaySettings.partial(),
  defaults: () => TRICKPLAY_DEFAULTS,
})

/** The settings in use: saved values over the defaults. */
export function trickplaySettings(): Promise<TrickplaySettings> {
  return store.read()
}

export function saveTrickplay(
  input: TrickplaySettings,
): Promise<TrickplaySettings> {
  return store.save(input)
}

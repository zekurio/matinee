import {
  audioFormatName,
  type EncoderCount,
  type NamedCount,
  type QualityStat,
  videoCodecName,
} from "@matinee/contracts"

/*
 * What the statistics call ffmpeg's values, so each client shows the
 * server's names instead of keeping its own table. These are product and
 * format names, the same in every language; what a client says around
 * them, like "on the CPU" or "not read yet", it says in its own.
 */

const ACCELERATIONS = new Map([
  ["vaapi", "VAAPI"],
  ["qsv", "Quick Sync"],
  ["nvenc", "NVENC"],
  ["videotoolbox", "VideoToolbox"],
])

const SOFTWARE_ENCODERS = new Map([
  ["libx264", "x264"],
  ["libx265", "x265"],
  ["libsvtav1", "SVT-AV1"],
])

/** `VAAPI H.264` for `h264_vaapi`, `x264` on the CPU for `libx264`. */
export function encoderLabel(
  encoder: string,
): Pick<EncoderCount, "label" | "cpu"> {
  const software = SOFTWARE_ENCODERS.get(encoder)
  if (software) return { label: software, cpu: true }
  const [codec = encoder, acceleration = ""] = encoder.split("_")
  const name = ACCELERATIONS.get(acceleration)
  return {
    label: name ? `${name} ${videoCodecName(codec)}` : encoder,
    cpu: false,
  }
}

export function encoderCounts(rows: NamedCount[]): EncoderCount[] {
  return rows.map((row) => ({ ...row, ...encoderLabel(row.name) }))
}

const RESOLUTION_ORDER = ["4K", "1440p", "1080p", "720p", "480p", "SD"]

const DYNAMIC_RANGES = new Map([
  ["dolby-vision", "Dolby Vision"],
  ["hdr10", "HDR10"],
  ["hlg", "HLG"],
  ["sdr", "SDR"],
])

type QualityRow = Omit<QualityStat, "label">

/** `order` first, in its order, then anything else, then `unknown`. */
function inOrder(rows: QualityRow[], order: string[]): QualityRow[] {
  const place = (name: string) => {
    if (name === "unknown") return order.length + 1
    const index = order.indexOf(name)
    return index === -1 ? order.length : index
  }
  return rows.toSorted((a, b) => place(a.name) - place(b.name))
}

function labelled(
  rows: QualityRow[],
  name: (value: string) => string,
): QualityStat[] {
  return rows.map((row) => ({
    ...row,
    label: row.name === "unknown" ? null : name(row.name),
  }))
}

/** Best first, named as the player names them. */
export function resolutionRows(rows: QualityRow[]): QualityStat[] {
  return labelled(inOrder(rows, RESOLUTION_ORDER), (name) => name)
}

/** Dolby Vision, HDR10, HLG, then SDR. */
export function dynamicRangeRows(rows: QualityRow[]): QualityStat[] {
  return labelled(
    inOrder(rows, [...DYNAMIC_RANGES.keys()]),
    (name) => DYNAMIC_RANGES.get(name) ?? name,
  )
}

export function videoCodecRows(rows: QualityRow[]): QualityStat[] {
  return labelled(rows, videoCodecName)
}

export function audioCodecRows(rows: QualityRow[]): QualityStat[] {
  return labelled(rows, (codec) => audioFormatName(codec))
}

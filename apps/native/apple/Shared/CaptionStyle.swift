// SPDX-License-Identifier: GPL-3.0-only
import CoreGraphics
import MatineeApp
import MediaAccessibility

func systemCaptionStyle() -> SystemCaptionStyle {
  func argb(_ color: CGColor, _ opacity: CGFloat) -> Int64 {
    let rgb =
      color.converted(to: CGColorSpace(name: CGColorSpace.sRGB)!, intent: .defaultIntent, options: nil)?.components
      ?? [1, 1, 1, 1]
    let channels = rgb.count >= 3 ? Array(rgb.prefix(3)) : [rgb[0], rgb[0], rgb[0]]
    return ([opacity] + channels).reduce(Int64(0)) { ($0 << 8) | Int64((min(max($1, 0), 1) * 255).rounded()) }
  }
  let edge: SubtitleEdge =
    switch MACaptionAppearanceGetTextEdgeStyle(.user, nil) {
    case .raised: .raised
    case .depressed: .depressed
    case .uniform: .outline
    case .dropShadow: .shadow
    default: .none
    }
  return SystemCaptionStyle(
    foregroundArgb: argb(
      owned(MACaptionAppearanceCopyForegroundColor(.user, nil)),
      MACaptionAppearanceGetForegroundOpacity(.user, nil)
    ),
    backgroundArgb: argb(
      owned(MACaptionAppearanceCopyBackgroundColor(.user, nil)),
      MACaptionAppearanceGetBackgroundOpacity(.user, nil)
    ),
    windowArgb: argb(
      owned(MACaptionAppearanceCopyWindowColor(.user, nil)),
      MACaptionAppearanceGetWindowOpacity(.user, nil)
    ),
    edge: edge,
    edgeColorArgb: 0xFF00_0000,
    scale: Double(MACaptionAppearanceGetRelativeCharacterSize(.user, nil))
  )
}

private func owned(_ color: Unmanaged<CGColor>) -> CGColor { color.takeRetainedValue() }
private func owned(_ color: CGColor) -> CGColor { color }

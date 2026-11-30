package io.github.zekurio.matinee.ui.kit

import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.Easing

object KitMotion {
    val easing: Easing = CubicBezierEasing(0.4f, 0f, 0.2f, 1f)
    val exitEasing: Easing = CubicBezierEasing(0.4f, 0f, 1f, 1f)
    val pressEasing: Easing = CubicBezierEasing(0f, 0f, 0.2f, 1f)

    const val pageMs: Int = 300
    const val moveMs: Int = 300
    const val enterMs: Int = 250
    const val exitMs: Int = 200
    const val colorMs: Int = 200
    const val pressMs: Int = 100
    const val releaseMs: Int = 300
}

object TvMotion {
    val easing: Easing = CubicBezierEasing(0.22f, 1f, 0.36f, 1f)
    val exitEasing: Easing = CubicBezierEasing(0.4f, 0f, 1f, 1f)

    const val moveMs: Int = 280
    const val enterMs: Int = 200
    const val exitMs: Int = 150
    const val colorMs: Int = 120
    const val pageMs: Int = enterMs + exitMs
}

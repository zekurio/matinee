package io.github.zekurio.matinee.ui

import androidx.compose.ui.window.ComposeUIViewController
import io.github.zekurio.matinee.platform.PlatformServices
import io.github.zekurio.matinee.state.AppGraph
import platform.UIKit.UIViewController

/**
 * Apple host entry point shared by both iOS/iPadOS (`Matinee-iOS`) and Apple TV (`Matinee-tvOS`).
 * Sets `opaque = false` so the native `AVSampleBufferDisplayLayer` (MPVKit) renders smoothly behind
 * the transparent Compose player overlay with zero surface-embedding jank.
 */
class MatineeAppleHandle(
    val graph: AppGraph,
    val viewController: UIViewController,
) {
    fun handleBack(): Boolean = graph.router.handleBack()
}

fun createMatineeAppleHost(
    platform: PlatformServices,
    onExitApp: () -> Unit = {},
): MatineeAppleHandle {
    val graph = AppGraph(platform = platform)
    val vc = ComposeUIViewController(
        configure = {
            opaque = false
        },
    ) {
        MatineeApp(graph = graph, onExitApp = onExitApp)
    }
    return MatineeAppleHandle(graph = graph, viewController = vc)
}

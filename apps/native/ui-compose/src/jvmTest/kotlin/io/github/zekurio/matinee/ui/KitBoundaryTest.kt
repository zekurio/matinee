package io.github.zekurio.matinee.ui

import java.io.File
import kotlin.test.Test
import kotlin.test.assertTrue

/**
 * Enforces Matinee's design-system kit boundary:
 * no file in `:ui-compose` imports Material or Material3 components.
 */
class KitBoundaryTest {
    @Test
    fun noMaterialImportsAnywhereInUiCompose() {
        val root = File("src")
        assertTrue(root.exists(), "Expected src directory under ui-compose")
        val offenders = mutableListOf<String>()
        root.walkTopDown()
            .filter { it.isFile && it.extension == "kt" }
            .forEach { file ->
                file.readLines().forEachIndexed { idx, line ->
                    val trimmed = line.trim()
                    if (trimmed.startsWith("import androidx.compose.material") ||
                        trimmed.startsWith("import androidx.tv.material")
                    ) {
                        offenders.add("${file.path}:${idx + 1}: $trimmed")
                    }
                }
            }
        assertTrue(offenders.isEmpty(), "Disallowed Material imports found:\n${offenders.joinToString("\n")}")
    }
}

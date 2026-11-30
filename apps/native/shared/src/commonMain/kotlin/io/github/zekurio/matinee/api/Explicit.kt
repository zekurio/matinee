package io.github.zekurio.matinee.api

/**
 * Tri-state JSON field wrapper matching the server's optional-nullable schemas:
 * - Kotlin `null` reference: key omitted from JSON.
 * - `Explicit(null)`: key written with JSON `null`.
 * - `Explicit(value)`: key written with `value`.
 */
data class Explicit<out T : Any>(val value: T?)

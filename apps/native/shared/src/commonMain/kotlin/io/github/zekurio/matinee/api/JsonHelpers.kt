package io.github.zekurio.matinee.api

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.longOrNull

internal fun readJsonObject(element: JsonElement?): JsonObject =
    element as? JsonObject
        ?: throw IllegalArgumentException("Expected JSON object, got ${element?.let { it::class.simpleName } ?: "null"}")

internal fun readNullableJsonObject(element: JsonElement?): JsonObject? =
    when (element) {
        null, JsonNull -> null
        is JsonObject -> element
        else -> throw IllegalArgumentException("Expected JSON object or null, got ${element::class.simpleName}")
    }

internal fun readJsonElement(element: JsonElement?): JsonElement? =
    when (element) {
        null, JsonNull -> null
        else -> element
    }

internal fun readString(element: JsonElement?): String {
    val primitive = element as? JsonPrimitive
    if (primitive == null || !primitive.isString) {
        throw IllegalArgumentException("Expected JSON string, got $element")
    }
    return primitive.content
}

internal fun readNullableString(element: JsonElement?): String? =
    when (element) {
        null, JsonNull -> null
        else -> readString(element)
    }

internal fun readInt(element: JsonElement?): Int {
    val primitive = element as? JsonPrimitive
    if (primitive == null || primitive.isString) {
        throw IllegalArgumentException("Expected JSON integer, got $element")
    }
    return primitive.intOrNull
        ?: primitive.doubleOrNull?.takeIf { it == it.toInt().toDouble() }?.toInt()
        ?: throw IllegalArgumentException("Expected JSON integer, got $element")
}

internal fun readNullableInt(element: JsonElement?): Int? =
    when (element) {
        null, JsonNull -> null
        else -> readInt(element)
    }

internal fun readLong(element: JsonElement?): Long {
    val primitive = element as? JsonPrimitive
    if (primitive == null || primitive.isString) {
        throw IllegalArgumentException("Expected JSON long, got $element")
    }
    return primitive.longOrNull
        ?: primitive.doubleOrNull?.takeIf { it == it.toLong().toDouble() }?.toLong()
        ?: throw IllegalArgumentException("Expected JSON long, got $element")
}

internal fun readNullableLong(element: JsonElement?): Long? =
    when (element) {
        null, JsonNull -> null
        else -> readLong(element)
    }

internal fun readDouble(element: JsonElement?): Double {
    val primitive = element as? JsonPrimitive
    if (primitive == null || primitive.isString) {
        throw IllegalArgumentException("Expected JSON number, got $element")
    }
    return primitive.doubleOrNull
        ?: throw IllegalArgumentException("Expected JSON number, got $element")
}

internal fun readNullableDouble(element: JsonElement?): Double? =
    when (element) {
        null, JsonNull -> null
        else -> readDouble(element)
    }

internal fun readBoolean(element: JsonElement?): Boolean {
    val primitive = element as? JsonPrimitive
    if (primitive == null || primitive.isString) {
        throw IllegalArgumentException("Expected JSON boolean, got $element")
    }
    return primitive.booleanOrNull
        ?: throw IllegalArgumentException("Expected JSON boolean, got $element")
}

internal fun readNullableBoolean(element: JsonElement?): Boolean? =
    when (element) {
        null, JsonNull -> null
        else -> readBoolean(element)
    }

internal fun <T> readNullable(element: JsonElement?, decode: (JsonElement?) -> T): T? =
    when (element) {
        null, JsonNull -> null
        else -> decode(element)
    }

internal fun <T> readList(element: JsonElement?, decode: (JsonElement?) -> T): List<T> {
    val array = element as? JsonArray
        ?: throw IllegalArgumentException("Expected JSON array, got $element")
    return array.map { decode(it) }
}

internal fun <T> readMap(element: JsonElement?, decode: (JsonElement?) -> T): Map<String, T> {
    val obj = readJsonObject(element)
    return obj.mapValues { (_, v) -> decode(v) }
}

internal fun <T : Any> readExplicit(
    fields: JsonObject,
    key: String,
    decode: (JsonElement?) -> T,
): Explicit<T>? {
    if (!fields.containsKey(key)) return null
    val raw = fields[key]
    return if (raw == null || raw == JsonNull) Explicit(null) else Explicit(decode(raw))
}

package io.github.zekurio.matinee.api

import io.ktor.client.HttpClient
import io.ktor.client.request.HttpRequestBuilder
import io.ktor.client.request.forms.MultiPartFormDataContent
import io.ktor.client.request.forms.formData
import io.ktor.client.request.header
import io.ktor.client.request.prepareRequest
import io.ktor.client.request.request
import io.ktor.client.request.setBody
import io.ktor.client.statement.HttpResponse
import io.ktor.client.statement.bodyAsChannel
import io.ktor.client.statement.bodyAsText
import io.ktor.http.ContentType
import io.ktor.http.Headers
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpMethod
import io.ktor.http.Url
import io.ktor.http.contentType
import io.ktor.utils.io.readUTF8Line
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject

class FilePart(
    val bytes: ByteArray,
    val contentType: String,
    val filename: String,
)

sealed class RequestBody

class JsonBody(val value: JsonElement) : RequestBody()

class MultipartBody(
    val fields: Map<String, String> = emptyMap(),
    val files: Map<String, FilePart> = emptyMap(),
) : RequestBody()

class ApiException(
    val status: Int,
    val code: String? = null,
    override val message: String? = null,
    val data: JsonElement? = null,
) : Exception(message ?: code ?: "HTTP $status") {
    fun <T> dataAs(decode: (JsonElement?) -> T): T? {
        if (data == null) return null
        return runCatching { decode(data) }.getOrNull()
    }
}

class SessionChangedException : Exception("Session changed")

class NotConnectedException : Exception("Not connected to a server")

val apiJson: Json = Json {
    ignoreUnknownKeys = true
    isLenient = false
}

class ApiTransport(
    val paths: Paths,
    private val client: HttpClient,
    private val authorize: (HttpRequestBuilder, Url) -> Unit = { _, _ -> },
) {
    suspend fun <T> call(
        method: String,
        path: List<String>,
        decode: (JsonElement?) -> T,
        query: Map<String, String> = emptyMap(),
        body: RequestBody? = null,
    ): T {
        val url = paths.route(listOf("api", "v1") + path, query)
        val response = execute(method, url, accept = "application/json", body = body)
        val text = response.bodyAsText()
        if (response.status.value !in 200..299) {
            throw parseApiError(text, response.status.value)
        }
        val parsed = if (text.isBlank()) null else apiJson.parseToJsonElement(text)
        return decode(parsed)
    }

    suspend fun send(
        method: String,
        path: List<String>,
        query: Map<String, String> = emptyMap(),
        body: RequestBody? = null,
    ) {
        val url = paths.route(listOf("api", "v1") + path, query)
        val response = execute(method, url, accept = "application/json", body = body)
        val text = response.bodyAsText()
        if (response.status.value !in 200..299) {
            throw parseApiError(text, response.status.value)
        }
    }

    fun <T> events(
        method: String,
        path: List<String>,
        decode: (JsonElement?) -> T,
        query: Map<String, String> = emptyMap(),
        body: RequestBody? = null,
    ): Flow<T> = flow {
        val url = paths.route(listOf("api", "v1") + path, query)
        val statement = client.prepareRequest(url) {
            this.method = HttpMethod.parse(method)
            header(HttpHeaders.Accept, "text/event-stream")
            header(HttpHeaders.CacheControl, "no-cache")
            authorize(this, url)
            applyBody(body)
        }
        statement.execute { response ->
            if (response.status.value !in 200..299) {
                val text = response.bodyAsText()
                throw parseApiError(text, response.status.value)
            }
            val channel = response.bodyAsChannel()
            var event = ""
            val data = mutableListOf<String>()
            while (true) {
                val line = channel.readUTF8Line() ?: break
                if (line.isEmpty()) {
                    when {
                        event == "done" -> return@execute
                        event == "error" -> throw parseApiError(data.joinToString("\n"), null)
                        data.isNotEmpty() && (event.isEmpty() || event == "message") -> {
                            val payload = apiJson.parseToJsonElement(data.joinToString("\n"))
                            emit(decode(payload))
                        }
                    }
                    event = ""
                    data.clear()
                    continue
                }
                if (line.startsWith(':')) continue
                val colon = line.indexOf(':')
                val field = if (colon < 0) line else line.substring(0, colon)
                val rawValue = if (colon < 0) "" else line.substring(colon + 1)
                val value = if (rawValue.startsWith(' ')) rawValue.substring(1) else rawValue
                when (field) {
                    "event" -> event = value
                    "data" -> data.add(value)
                }
            }
            if (data.isNotEmpty()) {
                when {
                    event == "done" -> Unit
                    event == "error" -> throw parseApiError(data.joinToString("\n"), null)
                    event.isEmpty() || event == "message" -> {
                        val payload = apiJson.parseToJsonElement(data.joinToString("\n"))
                        emit(decode(payload))
                    }
                }
            }
        }
    }

    private suspend fun execute(
        method: String,
        url: Url,
        accept: String,
        body: RequestBody?,
    ): HttpResponse = client.request(url) {
        this.method = HttpMethod.parse(method)
        header(HttpHeaders.Accept, accept)
        authorize(this, url)
        applyBody(body)
    }

    private fun HttpRequestBuilder.applyBody(body: RequestBody?) {
        when (body) {
            null -> Unit
            is JsonBody -> {
                contentType(ContentType.Application.Json)
                setBody(apiJson.encodeToString(JsonElement.serializer(), body.value))
            }
            is MultipartBody -> {
                setBody(
                    MultiPartFormDataContent(
                        formData {
                            for ((k, v) in body.fields) {
                                append(k, v)
                            }
                            for ((k, file) in body.files) {
                                append(
                                    k,
                                    file.bytes,
                                    Headers.build {
                                        append(HttpHeaders.ContentType, file.contentType)
                                        append(
                                            HttpHeaders.ContentDisposition,
                                            "filename=\"${file.filename.replace("\"", "")}\"",
                                        )
                                    },
                                )
                            }
                        },
                    ),
                )
            }
        }
    }
}

fun parseApiError(text: String, httpStatus: Int?): ApiException {
    val parsed = runCatching { apiJson.parseToJsonElement(text) }.getOrNull() as? JsonObject
        ?: return ApiException(status = httpStatus ?: 500)
    val status = httpStatus ?: runCatching { readNullableInt(parsed["status"]) }.getOrNull() ?: 500
    val code = runCatching { readNullableString(parsed["code"]) }.getOrNull()
    val rawMessage = runCatching { readNullableString(parsed["message"]) }.getOrNull()?.trim()
    val message = rawMessage?.takeIf { it.isNotEmpty() }
    val data = parsed["data"]
    return ApiException(status = status, code = code, message = message, data = data)
}

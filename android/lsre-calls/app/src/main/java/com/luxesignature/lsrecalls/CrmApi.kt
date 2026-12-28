package com.luxesignature.lsrecalls

import android.content.ContentResolver
import android.net.Uri
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

/** The CRM's /api/calls endpoints. */
class CrmApi(private val baseUrl: String, private val token: String?) {

    class HttpError(val status: Int, val code: String?) : IOException("HTTP $status ${code ?: ""}")

    fun pair(code: String, deviceName: String): JSONObject =
        request("POST", "/api/calls/pair", JSONObject().put("code", code).put("deviceName", deviceName))

    /** Checks the phone is still paired and tells the CRM whether it still has call access and a folder. */
    fun me(health: String, sms: Boolean, location: String): JSONObject =
        request("GET", "/api/calls/me?health=$health&sms=${if (sms) "on" else "off"}&location=$location", null)

    /** The phone's positions during working hours. */
    fun location(points: JSONArray): JSONObject = request("POST", "/api/calls/location", JSONObject().put("points", points))

    /** Which of these hashed numbers (sha256 of the last 9 digits) belong to clients. */
    fun smsMatch(hashes: JSONArray): JSONObject = request("POST", "/api/calls/sms/match", JSONObject().put("hashes", hashes))

    /** Text messages with clients, up to 100 at a time. */
    fun smsUpload(messages: JSONArray): JSONObject = request("POST", "/api/calls/sms", JSONObject().put("messages", messages))

    /** An admin's unlock code for this phone's settings. */
    fun unlock(code: String): JSONObject = request("POST", "/api/calls/unlock", JSONObject().put("code", code))

    fun report(call: JSONObject): JSONObject = request("POST", "/api/calls/recordings", call)

    fun complete(id: String): JSONObject = request("POST", "/api/calls/recordings/$id/complete", JSONObject())

    /** Streams the recording to where the CRM said (straight to storage, or to the CRM itself). */
    fun upload(target: JSONObject, resolver: ContentResolver, file: Uri, size: Long) {
        val url = URL(target.getString("url"))
        val conn = url.openConnection() as HttpURLConnection
        try {
            conn.requestMethod = target.optString("method", "PUT")
            conn.doOutput = true
            conn.connectTimeout = 20_000
            conn.readTimeout = 120_000
            conn.setFixedLengthStreamingMode(size)
            val headers = target.optJSONObject("headers")
            headers?.keys()?.forEach { conn.setRequestProperty(it, headers.getString(it)) }
            // Only uploads to the CRM itself carry the device token, never those to storage.
            if (url.toString().startsWith(baseUrl) && token != null) conn.setRequestProperty("Authorization", "Bearer $token")
            resolver.openInputStream(file)!!.use { input -> conn.outputStream.use { input.copyTo(it, 64 * 1024) } }
            val status = conn.responseCode
            if (status !in 200..299) throw HttpError(status, null)
        } finally {
            conn.disconnect()
        }
    }

    private fun request(method: String, path: String, body: JSONObject?): JSONObject {
        val conn = URL(baseUrl + path).openConnection() as HttpURLConnection
        try {
            conn.requestMethod = method
            conn.connectTimeout = 20_000
            conn.readTimeout = 30_000
            conn.setRequestProperty("Accept", "application/json")
            if (token != null) conn.setRequestProperty("Authorization", "Bearer $token")
            if (body != null) {
                conn.doOutput = true
                conn.setRequestProperty("Content-Type", "application/json")
                conn.outputStream.use { it.write(body.toString().toByteArray()) }
            }
            val status = conn.responseCode
            val stream = if (status in 200..299) conn.inputStream else conn.errorStream
            val text = stream?.bufferedReader()?.use { it.readText() } ?: ""
            val json = runCatching { JSONObject(text) }.getOrElse { JSONObject() }
            if (status !in 200..299) throw HttpError(status, json.optString("error").ifEmpty { null })
            return json
        } finally {
            conn.disconnect()
        }
    }
}

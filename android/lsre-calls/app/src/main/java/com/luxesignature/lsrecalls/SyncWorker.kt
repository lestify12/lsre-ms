package com.luxesignature.lsrecalls

import android.content.Context
import android.net.Uri
import android.provider.CallLog
import android.provider.DocumentsContract
import android.provider.Telephony
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import org.json.JSONArray
import org.json.JSONObject
import java.security.MessageDigest
import java.io.File
import java.io.IOException
import java.time.Instant
import kotlin.math.abs

/**
 * Sends finished calls to the CRM: for each call in the phone's call log since pairing, finds its recording (one
 * LSRE Calls made itself, or else one the phone's own recorder saved in the chosen folder, by time), reports the call
 * and uploads the recording.
 */
class SyncWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {

    private data class Call(val id: Long, val number: String, val inbound: Boolean, val start: Long, val durationSec: Long) {
        val end get() = start + durationSec * 1000
    }

    /** `start` and `file` are set for recordings LSRE Calls made itself. */
    private data class Recording(val uri: Uri, val name: String, val modified: Long, val size: Long, val start: Long? = null, val file: File? = null)

    override suspend fun doWork(): Result {
        val prefs = Prefs(applicationContext)
        val token = prefs.token ?: return Result.success()
        val api = CrmApi(prefs.crmUrl, token)
        val access = Permissions.granted(applicationContext)
        val recorderOn = prefs.recordCalls && CallRecorderService.isOn(applicationContext)
        val health = if (!access) "no_access" else if (!recorderOn && prefs.folderUri == null) "no_folder" else "ok"
        var sent = 0
        try {
            // Tells admins in the CRM if call access or the folder was taken away.
            val smsOn = Permissions.sms(applicationContext)
            val me = api.me(health, smsOn, PhoneLocation.access(applicationContext))
            me.optJSONObject("location")?.let { loc ->
                prefs.locationEnabled = loc.optBoolean("enabled")
                prefs.locationStart = loc.optInt("startMinute", 540)
                prefs.locationEnd = loc.optInt("endMinute", 1140)
                val days = loc.optJSONArray("days")
                if (days != null) prefs.locationDays = (0 until days.length()).map { days.getInt(it) }.toSet()
            }
            // Location + Guard: one position per check, during working hours only.
            if (PhoneLocation.inWorkHours(prefs)) {
                PhoneLocation.current(applicationContext)?.let { fix ->
                    val point = JSONObject()
                        .put("at", Instant.ofEpochMilli(fix.time).toString())
                        .put("lat", fix.latitude)
                        .put("lng", fix.longitude)
                        .put("mock", PhoneLocation.isMock(fix))
                    if (fix.hasAccuracy()) point.put("accuracy", fix.accuracy.toDouble())
                    api.location(JSONArray().put(point))
                }
            }
            if (!access) {
                prefs.lastMessage = "Call access is off. Ask an admin."
                return Result.success()
            }
            val calls = readCalls(prefs.since).filterNot { prefs.isSent(it.id) }
            val own = listOwnRecordings()
            val recordings = listRecordings(prefs.folderUri)
            val used = mutableSetOf<Uri>()
            for (call in calls) {
                val recording = findOwnRecording(call, own, used) ?: findRecording(call, recordings, used)
                // The recorder may still be saving the file: try again shortly.
                if (recording == null && (recorderOn || prefs.folderUri != null) && System.currentTimeMillis() - call.end < WAIT_FOR_FILE_MS) break
                send(api, call, recording)
                recording?.let { used += it.uri }
                // Our own copy is not kept on the phone once it is in the CRM.
                recording?.file?.delete()
                prefs.markSent(call.id)
                sent++
            }
            // Recordings that matched no call (a call too short for the call log, say) are dropped after a day.
            own.filter { it.uri !in used && System.currentTimeMillis() - it.modified > DAY_MS }.forEach { it.file?.delete() }
            val texts = if (smsOn) syncTexts(api, prefs) else 0
            prefs.lastSync = System.currentTimeMillis()
            prefs.lastMessage = if (texts > 0) "Sent $sent call${if (sent == 1) "" else "s"} and $texts text${if (texts == 1) "" else "s"}" else if (sent > 0) "Sent $sent call${if (sent == 1) "" else "s"}" else "Up to date"
            return Result.success()
        } catch (e: CrmApi.HttpError) {
            if (e.status == 401) {
                prefs.unpair()
                prefs.lastMessage = "Unpaired in the CRM. Pair this phone again."
                Notify.show(applicationContext, "LSRE Calls is not connected", "Open the app and pair this phone again.")
                return Result.success()
            }
            prefs.lastMessage = "CRM error ${e.status} ${e.code ?: ""}".trim()
            return Result.retry()
        } catch (e: IOException) {
            prefs.lastMessage = "No connection, will retry"
            return Result.retry()
        }
    }

    private fun send(api: CrmApi, call: Call, recording: Recording?) {
        val body = JSONObject()
            .put("callId", call.id.toString())
            .put("phone", call.number)
            .put("direction", if (call.inbound) "inbound" else "outbound")
            .put("startedAt", Instant.ofEpochMilli(call.start).toString())
            .put("durationSec", call.durationSec)
            .put("hasRecording", recording != null)
        if (recording != null) {
            body.put("mimeType", mimeFor(recording.name)).put("sizeBytes", recording.size)
        }
        val answer = api.report(body)
        if (answer.optString("status") != "upload" || recording == null) return
        api.upload(answer.getJSONObject("upload"), applicationContext.contentResolver, recording.uri, recording.size)
        api.complete(answer.getString("id"))
    }

    private data class Text(val id: Long, val number: String, val inbound: Boolean, val date: Long, val body: String) {
        /** The number's last 9 digits; null for short codes and named senders (banks, services), which are never sent. */
        val tail: String? get() = number.filter { it.isDigit() }.takeIf { it.length >= 9 }?.takeLast(9)
    }

    /**
     * Sends text messages with clients. The CRM is first asked which numbers are clients, with only a hash of each
     * number's last 9 digits; messages with any other number are never sent. Returns how many were sent.
     */
    private fun syncTexts(api: CrmApi, prefs: Prefs): Int {
        var total = 0
        repeat(5) {
            val batch = readTexts(prefs.smsCursor, prefs.since)
            if (batch.isEmpty()) return total
            val hashes = batch.mapNotNull { it.tail }.distinct().associateBy { sha256(it) }
            val clients = if (hashes.isEmpty()) emptySet() else {
                val answer = api.smsMatch(JSONArray(hashes.keys.toList())).optJSONArray("clients") ?: JSONArray()
                (0 until answer.length()).mapNotNull { hashes[answer.getString(it)] }.toSet()
            }
            batch.filter { it.tail in clients }.chunked(100).forEach { chunk ->
                val messages = JSONArray()
                chunk.forEach { t ->
                    messages.put(
                        JSONObject()
                            .put("id", t.id.toString())
                            .put("phone", t.number)
                            .put("direction", if (t.inbound) "inbound" else "outbound")
                            .put("body", t.body.take(5000))
                            .put("sentAt", Instant.ofEpochMilli(t.date).toString()),
                    )
                }
                total += api.smsUpload(messages).optInt("stored")
            }
            prefs.smsCursor = batch.maxOf { it.id }
            if (batch.size < TEXT_BATCH) return total
        }
        return total
    }

    /** Received and sent texts newer than the cursor, and not from before pairing. */
    private fun readTexts(cursor: Long, since: Long): List<Text> {
        val out = mutableListOf<Text>()
        val projection = arrayOf(Telephony.Sms._ID, Telephony.Sms.ADDRESS, Telephony.Sms.TYPE, Telephony.Sms.DATE, Telephony.Sms.BODY)
        val selection = "${Telephony.Sms._ID} > ? AND ${Telephony.Sms.DATE} >= ? AND ${Telephony.Sms.TYPE} IN (${Telephony.Sms.MESSAGE_TYPE_INBOX}, ${Telephony.Sms.MESSAGE_TYPE_SENT})"
        applicationContext.contentResolver.query(Telephony.Sms.CONTENT_URI, projection, selection, arrayOf(cursor.toString(), since.toString()), "${Telephony.Sms._ID} ASC")?.use { c ->
            while (c.moveToNext() && out.size < TEXT_BATCH) {
                out += Text(
                    id = c.getLong(0),
                    number = c.getString(1) ?: "",
                    inbound = c.getInt(2) == Telephony.Sms.MESSAGE_TYPE_INBOX,
                    date = c.getLong(3),
                    body = c.getString(4) ?: "",
                )
            }
        }
        return out
    }

    private fun sha256(s: String): String =
        MessageDigest.getInstance("SHA-256").digest(s.toByteArray()).joinToString("") { "%02x".format(it) }

    private fun readCalls(since: Long): List<Call> {
        val out = mutableListOf<Call>()
        val projection = arrayOf(CallLog.Calls._ID, CallLog.Calls.NUMBER, CallLog.Calls.TYPE, CallLog.Calls.DATE, CallLog.Calls.DURATION)
        val selection = "${CallLog.Calls.DATE} >= ? AND ${CallLog.Calls.DURATION} > 0 AND ${CallLog.Calls.TYPE} IN (${CallLog.Calls.INCOMING_TYPE}, ${CallLog.Calls.OUTGOING_TYPE})"
        applicationContext.contentResolver.query(CallLog.Calls.CONTENT_URI, projection, selection, arrayOf(since.toString()), "${CallLog.Calls.DATE} ASC")?.use { c ->
            while (c.moveToNext()) {
                out += Call(
                    id = c.getLong(0),
                    number = c.getString(1) ?: "",
                    inbound = c.getInt(2) == CallLog.Calls.INCOMING_TYPE,
                    start = c.getLong(3),
                    durationSec = c.getLong(4),
                )
            }
        }
        return out
    }

    /** Recordings LSRE Calls made itself: rec_<start>_<end>.m4a in its own storage. */
    private fun listOwnRecordings(): List<Recording> =
        CallRecorderService.recordingsDir(applicationContext).listFiles().orEmpty().mapNotNull { f ->
            val m = OWN_NAME.matchEntire(f.name) ?: return@mapNotNull null
            Recording(Uri.fromFile(f), f.name, m.groupValues[2].toLong(), f.length(), m.groupValues[1].toLong(), f)
        }

    /** Our own recording that overlaps the call most (it starts when the line opens, before the call log's time for incoming calls). */
    private fun findOwnRecording(call: Call, recordings: List<Recording>, used: Set<Uri>): Recording? {
        val from = call.start - 5_000
        val to = call.end + 120_000 // the call log's length leaves out ringing on outgoing calls
        return recordings
            .filter { it.uri !in used && it.size > 0 }
            .map { it to (minOf(it.modified, to) - maxOf(it.start!!, from)) }
            .filter { it.second > 0 }
            .maxByOrNull { it.second }
            ?.first
    }

    /** The audio files in the chosen folder and the folders inside it. */
    private fun listRecordings(folder: String?): List<Recording> {
        if (folder == null) return emptyList()
        val tree = Uri.parse(folder)
        val out = mutableListOf<Recording>()
        fun walk(docId: String, depth: Int) {
            val children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, docId)
            val projection = arrayOf(
                DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                DocumentsContract.Document.COLUMN_MIME_TYPE,
                DocumentsContract.Document.COLUMN_LAST_MODIFIED,
                DocumentsContract.Document.COLUMN_SIZE,
            )
            runCatching {
                applicationContext.contentResolver.query(children, projection, null, null, null)?.use { c ->
                    while (c.moveToNext()) {
                        val id = c.getString(0)
                        val name = c.getString(1) ?: ""
                        val mime = c.getString(2) ?: ""
                        if (mime == DocumentsContract.Document.MIME_TYPE_DIR) {
                            if (depth < 2) walk(id, depth + 1)
                        } else if (mime.startsWith("audio/") || AUDIO.any { name.lowercase().endsWith(it) }) {
                            out += Recording(DocumentsContract.buildDocumentUriUsingTree(tree, id), name, c.getLong(3), c.getLong(4))
                        }
                    }
                }
            }
        }
        walk(DocumentsContract.getTreeDocumentId(tree), 0)
        return out
    }

    /** The recording saved closest to the end of the call, within a few minutes of it. */
    private fun findRecording(call: Call, recordings: List<Recording>, used: Set<Uri>): Recording? {
        val digits = call.number.filter { it.isDigit() }.takeLast(7)
        return recordings
            .filter { it.uri !in used && it.size > 0 && it.modified >= call.start - 60_000 && it.modified <= call.end + 5 * 60_000 }
            .minByOrNull { r ->
                val byName = if (digits.length == 7 && r.name.filter { it.isDigit() }.contains(digits)) 0L else 60_000L
                abs(r.modified - call.end) + byName
            }
    }

    private fun mimeFor(name: String): String = when (name.substringAfterLast('.', "").lowercase()) {
        "mp3" -> "audio/mpeg"
        "amr" -> "audio/amr"
        "3gp", "3gpp" -> "audio/3gpp"
        "wav" -> "audio/wav"
        "ogg", "opus" -> "audio/ogg"
        "aac" -> "audio/aac"
        else -> "audio/mp4"
    }

    companion object {
        private const val WAIT_FOR_FILE_MS = 3 * 60_000L
        private const val DAY_MS = 24 * 60 * 60_000L
        private const val TEXT_BATCH = 300
        private val OWN_NAME = Regex("rec_(\\d+)_(\\d+)\\.m4a")
        private val AUDIO = listOf(".m4a", ".mp3", ".amr", ".3gp", ".wav", ".ogg", ".opus", ".aac")
    }
}

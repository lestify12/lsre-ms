package com.luxesignature.lsrecalls

import android.accessibilityservice.AccessibilityService
import android.content.ComponentName
import android.content.Context
import android.media.MediaRecorder
import android.os.Build
import android.provider.Settings
import android.telephony.PhoneStateListener
import android.telephony.TelephonyCallback
import android.telephony.TelephonyManager
import android.view.accessibility.AccessibilityEvent
import java.io.File

/**
 * Records phone calls itself, for phones whose own Phone app can't save recordings where LSRE Calls can read them
 * (Google's Phone app, UAE Samsungs). Android lets an app record during a call only while it has an accessibility
 * service switched on, so the recording happens here. It reads nothing on screen.
 *
 * How much of the other person is heard depends on the phone: the sound source can be changed in Admin settings.
 * Each recording is saved as rec_<start>_<end>.m4a in the app's own storage; SyncWorker matches it to the call in the
 * call log, uploads it and deletes it.
 */
class CallRecorderService : AccessibilityService() {
    private var recorder: MediaRecorder? = null
    private var file: File? = null
    private var startedAt = 0L
    private var telephonyCallback: Any? = null

    override fun onServiceConnected() {
        super.onServiceConnected()
        val tm = getSystemService(TelephonyManager::class.java)
        runCatching {
            if (Build.VERSION.SDK_INT >= 31) {
                val cb = object : TelephonyCallback(), TelephonyCallback.CallStateListener {
                    override fun onCallStateChanged(state: Int) = onCallState(state)
                }
                tm.registerTelephonyCallback(mainExecutor, cb)
                telephonyCallback = cb
            } else {
                @Suppress("DEPRECATION")
                val l = object : PhoneStateListener() {
                    @Deprecated("Deprecated in Java")
                    override fun onCallStateChanged(state: Int, phoneNumber: String?) = onCallState(state)
                }
                @Suppress("DEPRECATION")
                tm.listen(l, PhoneStateListener.LISTEN_CALL_STATE)
                telephonyCallback = l
            }
        }
    }

    private fun onCallState(state: Int) {
        when (state) {
            TelephonyManager.CALL_STATE_OFFHOOK -> start()
            TelephonyManager.CALL_STATE_IDLE -> stop()
        }
    }

    private fun start() {
        if (recorder != null) return
        val prefs = Prefs(this)
        if (!prefs.paired || !prefs.recordCalls) return
        val dir = recordingsDir(this)
        val begin = System.currentTimeMillis()
        val out = File(dir, "rec_${begin}.part")
        for (source in sources(prefs.audioSource)) {
            val r = if (Build.VERSION.SDK_INT >= 31) MediaRecorder(this) else @Suppress("DEPRECATION") MediaRecorder()
            try {
                r.setAudioSource(source)
                r.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
                r.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
                r.setAudioChannels(1)
                r.setAudioSamplingRate(44_100)
                r.setAudioEncodingBitRate(64_000)
                r.setOutputFile(out.absolutePath)
                r.prepare()
                r.start()
                recorder = r
                file = out
                startedAt = begin
                prefs.lastRecorderError = null
                return
            } catch (e: Exception) {
                r.release()
                out.delete()
                prefs.lastRecorderError = "Could not record (${e.javaClass.simpleName})"
            }
        }
    }

    private fun stop() {
        val r = recorder ?: return
        val out = file
        recorder = null
        file = null
        val ok = runCatching { r.stop() }.isSuccess
        r.release()
        if (out == null) return
        val end = System.currentTimeMillis()
        if (ok && out.length() > 0 && end - startedAt > 1_000) {
            out.renameTo(File(out.parentFile, "rec_${startedAt}_${end}.m4a"))
            Sync.soon(this, 20)
        } else {
            out.delete()
        }
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) = Unit

    override fun onInterrupt() = Unit

    override fun onDestroy() {
        stop()
        val tm = getSystemService(TelephonyManager::class.java)
        runCatching {
            val cb = telephonyCallback
            if (Build.VERSION.SDK_INT >= 31 && cb is TelephonyCallback) tm.unregisterTelephonyCallback(cb)
            @Suppress("DEPRECATION")
            if (cb is PhoneStateListener) tm.listen(cb, PhoneStateListener.LISTEN_NONE)
        }
        super.onDestroy()
    }

    companion object {
        /** The sound sources an admin can pick; "auto" tries them in this order. */
        val SOURCES = linkedMapOf(
            "auto" to "Automatic",
            "voice_recognition" to "Voice recognition",
            "voice_communication" to "Voice call",
            "mic" to "Microphone",
        )

        private fun sources(choice: String): List<Int> = when (choice) {
            "voice_recognition" -> listOf(MediaRecorder.AudioSource.VOICE_RECOGNITION)
            "voice_communication" -> listOf(MediaRecorder.AudioSource.VOICE_COMMUNICATION)
            "mic" -> listOf(MediaRecorder.AudioSource.MIC)
            else -> listOf(MediaRecorder.AudioSource.VOICE_RECOGNITION, MediaRecorder.AudioSource.VOICE_COMMUNICATION, MediaRecorder.AudioSource.MIC)
        }

        fun recordingsDir(context: Context) = File(context.filesDir, "rec").apply { mkdirs() }

        /** Whether the admin has switched the recorder on in Android's accessibility settings. */
        fun isOn(context: Context): Boolean {
            val me = ComponentName(context, CallRecorderService::class.java)
            val list = Settings.Secure.getString(context.contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES) ?: return false
            return list.split(':').any { ComponentName.unflattenFromString(it) == me }
        }
    }
}

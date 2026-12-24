package com.luxesignature.lsrecalls

import android.accessibilityservice.AccessibilityService
import android.content.ComponentName
import android.content.Context
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.media.AudioManager
import android.media.MediaRecorder
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.telephony.PhoneStateListener
import android.telephony.TelephonyCallback
import android.telephony.TelephonyManager
import android.view.Gravity
import android.view.WindowManager
import android.view.accessibility.AccessibilityEvent
import android.widget.TextView
import java.io.File

/**
 * Records phone calls itself, for phones whose own Phone app can't save recordings where LSRE Calls can read them
 * (Google's Phone app, UAE Samsungs). Android lets an app record during a call only while it has an accessibility
 * service switched on, so the recording happens here. It reads nothing on screen.
 *
 * Android silences an app's recording during a call unless the app's recording started after the call's own, or the
 * app shows something on top. So recording starts a moment after the call connects, a small "● Recording" label
 * shows during the call, and if Android still silences it the recording restarts with the next sound source.
 * How much of the other person is heard depends on the phone: the sound source can be changed in Admin settings.
 * Each recording is saved as rec_<start>_<end>.m4a in the app's own storage; SyncWorker matches it to the call in the
 * call log, uploads it and deletes it.
 */
class CallRecorderService : AccessibilityService() {
    private var recorder: MediaRecorder? = null
    private var file: File? = null
    private var startedAt = 0L
    private var telephonyCallback: Any? = null
    private val main = Handler(Looper.getMainLooper())
    private var overlay: TextView? = null
    private var inCall = false
    private var sourceQueue: MutableList<Int> = mutableListOf()
    private var currentSource = 0
    private var peak = 0
    private var restarts = 0
    /** The call volume before we raised it, to put back after the call; null when we didn't change it. */
    private var savedCallVolume: Int? = null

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
            TelephonyManager.CALL_STATE_OFFHOOK -> {
                if (inCall) return
                val prefs = Prefs(this)
                if (!prefs.paired || !prefs.recordCalls) return
                inCall = true
                restarts = 0
                raiseCallVolume()
                showOverlay()
                RecordingNotice.start(this)
                sourceQueue = sources(prefs.audioSource).toMutableList()
                // Start after the call's own audio, so Android lets this recording hear it.
                main.postDelayed({ if (inCall) start() }, START_DELAY_MS)
            }
            TelephonyManager.CALL_STATE_IDLE -> {
                inCall = false
                main.removeCallbacksAndMessages(null)
                stop()
                hideOverlay()
                RecordingNotice.stop(this)
                restoreCallVolume()
            }
        }
    }

    /**
     * The other person is recorded through the microphone from the earpiece, so a louder earpiece means a clearer
     * recording. Full call volume for the call; the agent's own level comes back when it ends.
     */
    private fun raiseCallVolume() {
        runCatching {
            val am = getSystemService(AudioManager::class.java)
            val stream = AudioManager.STREAM_VOICE_CALL
            val max = am.getStreamMaxVolume(stream)
            val now = am.getStreamVolume(stream)
            if (now < max) {
                savedCallVolume = now
                am.setStreamVolume(stream, max, 0)
                // Some phones apply the in-call level only once the call audio is up: set it again a moment later.
                main.postDelayed({ runCatching { if (inCall) am.setStreamVolume(stream, max, 0) } }, 1_000)
            }
        }
    }

    private fun restoreCallVolume() {
        val v = savedCallVolume ?: return
        savedCallVolume = null
        runCatching { getSystemService(AudioManager::class.java).setStreamVolume(AudioManager.STREAM_VOICE_CALL, v, 0) }
    }

    /** A small label on top during the call: Android only lets an accessibility service record while it shows one. */
    private fun showOverlay() {
        if (overlay != null) return
        runCatching {
            val wm = getSystemService(WindowManager::class.java)
            val v = TextView(this).apply {
                text = "● Recording"
                textSize = 11f
                setTextColor(Color.WHITE)
                val pad = (6 * resources.displayMetrics.density).toInt()
                setPadding(pad * 2, pad, pad * 2, pad)
                background = GradientDrawable().apply {
                    setColor(Color.parseColor("#CCB91C1C"))
                    cornerRadius = 40f
                }
            }
            val lp = WindowManager.LayoutParams(
                WindowManager.LayoutParams.WRAP_CONTENT,
                WindowManager.LayoutParams.WRAP_CONTENT,
                WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE,
                PixelFormat.TRANSLUCENT,
            ).apply {
                gravity = Gravity.TOP or Gravity.END
                y = (40 * resources.displayMetrics.density).toInt()
                x = (12 * resources.displayMetrics.density).toInt()
            }
            wm.addView(v, lp)
            overlay = v
        }
    }

    private fun hideOverlay() {
        val v = overlay ?: return
        overlay = null
        runCatching { getSystemService(WindowManager::class.java).removeView(v) }
    }

    @android.annotation.SuppressLint("WrongConstant") // sources() only returns MediaRecorder.AudioSource values
    private fun start() {
        if (recorder != null) return
        val prefs = Prefs(this)
        val dir = recordingsDir(this)
        val begin = System.currentTimeMillis()
        val out = File(dir, "rec_${begin}.part")
        while (sourceQueue.isNotEmpty()) {
            val source = sourceQueue.removeAt(0)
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
                currentSource = source
                peak = 0
                prefs.lastRecorderError = null
                main.postDelayed({ measure() }, 500)
                main.postDelayed({ checkSilenced() }, SILENCE_CHECK_MS)
                return
            } catch (e: Exception) {
                r.release()
                out.delete()
                prefs.lastRecorderError = "Could not record (${e.javaClass.simpleName})"
            }
        }
    }

    /** The loudest sound so far (getMaxAmplitude reports the peak since the last call). */
    private fun measure() {
        val r = recorder ?: return
        peak = maxOf(peak, runCatching { r.maxAmplitude }.getOrDefault(0))
        main.postDelayed({ measure() }, 500)
    }

    /** If Android is silencing this recording (or no sound at all arrives), start again with the next sound source. */
    private fun checkSilenced() {
        val r = recorder ?: return
        val silenced = Build.VERSION.SDK_INT >= 29 && runCatching { r.activeRecordingConfiguration?.isClientSilenced == true }.getOrDefault(false)
        if (!silenced && peak > 0) return
        Prefs(this).lastRecorderError = if (silenced) "Android silenced the recording (${sourceName(currentSource)})" else "No sound arrived (${sourceName(currentSource)})"
        if (sourceQueue.isEmpty()) return // keep what we have: nothing else to try
        recorder = null
        val out = file
        file = null
        runCatching { r.stop() }
        r.release()
        out?.delete()
        restarts++
        if (inCall) start()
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
        Prefs(this).lastRecordingInfo =
            "Last call: ${sourceName(currentSource)}, " + (if (peak > 0) "sound heard (level $peak)" else "no sound heard") + if (restarts > 0) ", after $restarts retr${if (restarts == 1) "y" else "ies"}" else ""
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
        main.removeCallbacksAndMessages(null)
        stop()
        hideOverlay()
        restoreCallVolume()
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
        private const val START_DELAY_MS = 1_500L
        private const val SILENCE_CHECK_MS = 3_000L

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

        fun sourceName(source: Int) = when (source) {
            MediaRecorder.AudioSource.VOICE_RECOGNITION -> "Voice recognition"
            MediaRecorder.AudioSource.VOICE_COMMUNICATION -> "Voice call"
            MediaRecorder.AudioSource.MIC -> "Microphone"
            else -> "source $source"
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

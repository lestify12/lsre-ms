package com.luxesignature.lsrecalls

import android.content.Context
import android.content.SharedPreferences

/** What the app remembers: the CRM, the device token, the recordings folder and how far it has synced. */
class Prefs(context: Context) {
    private val p: SharedPreferences = context.getSharedPreferences("lsre-calls", Context.MODE_PRIVATE)

    var crmUrl: String
        get() = p.getString("crm", DEFAULT_CRM) ?: DEFAULT_CRM
        set(v) = p.edit().putString("crm", v.trim().trimEnd('/')).apply()

    var token: String?
        get() = p.getString("token", null)
        set(v) = p.edit().putString("token", v).apply()

    var userName: String?
        get() = p.getString("user", null)
        set(v) = p.edit().putString("user", v).apply()

    /** content:// address of the folder the phone's recorder saves call recordings in. */
    var folderUri: String?
        get() = p.getString("folder", null)
        set(v) = p.edit().putString("folder", v).apply()

    /** Calls that started before this (ms) are not sent: set when the phone is paired. */
    var since: Long
        get() = p.getLong("since", 0)
        set(v) = p.edit().putLong("since", v).apply()

    /** LSRE Calls records calls itself (needs its accessibility service on). On unless an admin turns it off. */
    var recordCalls: Boolean
        get() = p.getBoolean("recordCalls", true)
        set(v) = p.edit().putBoolean("recordCalls", v).apply()

    /** Which sound source the built-in recorder uses (see CallRecorderService.SOURCES). */
    var audioSource: String
        get() = p.getString("audioSource", "auto") ?: "auto"
        set(v) = p.edit().putString("audioSource", v).apply()

    var lastRecorderError: String?
        get() = p.getString("recorderError", null)
        set(v) = p.edit().putString("recorderError", v).apply()

    /** What the recorder saw on the last call (sound source, whether any sound came in): for admins testing a phone. */
    var lastRecordingInfo: String?
        get() = p.getString("recordingInfo", null)
        set(v) = p.edit().putString("recordingInfo", v).apply()

    var lastSync: Long
        get() = p.getLong("lastSync", 0)
        set(v) = p.edit().putLong("lastSync", v).apply()

    var lastMessage: String?
        get() = p.getString("lastMessage", null)
        set(v) = p.edit().putString("lastMessage", v).apply()

    /** The newest text message (its id on the phone) already looked at; texts from before pairing are never sent. */
    var smsCursor: Long
        get() = p.getLong("smsCursor", -1)
        set(v) = p.edit().putLong("smsCursor", v).apply()

    /** Location + Guard, as the CRM last said: on or off, and the working hours (minutes, Dubai time) and days (1 Monday). */
    var locationEnabled: Boolean
        get() = p.getBoolean("locEnabled", false)
        set(v) = p.edit().putBoolean("locEnabled", v).apply()

    var locationStart: Int
        get() = p.getInt("locStart", 540)
        set(v) = p.edit().putInt("locStart", v).apply()

    var locationEnd: Int
        get() = p.getInt("locEnd", 1140)
        set(v) = p.edit().putInt("locEnd", v).apply()

    var locationDays: Set<Int>
        get() = (p.getString("locDays", "1,2,3,4,5,6") ?: "").split(',').mapNotNull { it.toIntOrNull() }.toSet()
        set(v) = p.edit().putString("locDays", v.joinToString(",")).apply()

    /** Call-log ids already in the CRM (kept for the last 500 calls). */
    fun isSent(callId: Long): Boolean = sent().contains(callId.toString())

    fun markSent(callId: Long) {
        val list = (sent() + callId.toString()).takeLast(500)
        p.edit().putString("sent", list.joinToString(",")).apply()
    }

    private fun sent(): List<String> = p.getString("sent", "")!!.split(',').filter { it.isNotEmpty() }

    /** Until when (ms) an admin unlock code has opened the locked settings. */
    var unlockedUntil: Long
        get() = p.getLong("unlockedUntil", 0)
        set(v) = p.edit().putLong("unlockedUntil", v).apply()

    /** Settings are open before pairing, and afterwards only for a while after an admin unlock code. */
    val locked: Boolean get() = paired && System.currentTimeMillis() > unlockedUntil

    /** An admin has the settings open (just after pairing, or with an unlock code). */
    val setupOpen: Boolean get() = paired && System.currentTimeMillis() <= unlockedUntil

    val paired: Boolean get() = !token.isNullOrEmpty()

    fun unpair() {
        p.edit().remove("token").remove("user").apply()
    }

    companion object {
        const val DEFAULT_CRM = "https://crm.luxesignaturerealestate.com"
    }
}

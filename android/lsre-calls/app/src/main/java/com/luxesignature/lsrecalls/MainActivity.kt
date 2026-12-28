package com.luxesignature.lsrecalls

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.DocumentsContract
import android.provider.Settings
import android.text.InputType
import android.view.Gravity
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import java.text.DateFormat
import java.util.Date

/**\n * Locked from the first launch. An admin types the pairing code from the CRM, which opens the setup (call access,\n * recordings folder, background) for a while; after that the agent only sees the status, and any change needs an\n * admin unlock code.\n */
class MainActivity : Activity() {
    private lateinit var prefs: Prefs
    private lateinit var root: LinearLayout

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        prefs = Prefs(this)
        root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(28), dp(20), dp(28))
        }
        setContentView(ScrollView(this).apply {
            setBackgroundColor(Color.parseColor("#F4F4F5"))
            addView(root)
        })
        Sync.schedule(this)
    }

    override fun onResume() {
        super.onResume()
        render()
    }

    private fun render() {
        root.removeAllViews()
        root.addView(text("LSRE Calls", 24f, bold = true))
        root.addView(text("Sends client calls, their recordings and text messages with clients to the CRM.", 14f, color = GREY).apply { setPadding(0, dp(4), 0, dp(16)) })
        when {
            !prefs.paired && !prefs.setupOpen -> renderAdminGate()
            prefs.setupOpen -> renderSetup()
            else -> renderLocked()
        }
    }

    /** A new phone: nothing works until an admin types the pairing code from the CRM. */
    private fun renderAdminGate() {
        root.addView(card("Admin setup", "This phone is set up by an admin. In the CRM open Calls → Manage phones → Set up a phone, choose who uses this phone and type the code here.") {
            val code = input("Admin code", "", InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS)
            addView(code)
            addView(button("Start setup") { pair(prefs.crmUrl, code.text.toString()) })
        })
    }

    /** Paired and locked: what the agent sees. Status only; every change needs an admin unlock code. */
    private fun renderLocked() {
        val hasAccess = Permissions.granted(this)
        val folder = prefs.folderUri
        val last = if (prefs.lastSync > 0) DateFormat.getDateTimeInstance(DateFormat.MEDIUM, DateFormat.SHORT).format(Date(prefs.lastSync)) else "never"
        val problems = buildList {
            if (!hasAccess) add("Call access is off.")
            if (!CallRecorderService.isOn(this@MainActivity) && folder == null) add("Call recording is off.")
            if (!Permissions.sms(this@MainActivity)) add("Text messages are off.")
            if (prefs.locationEnabled && PhoneLocation.access(this@MainActivity) != "on") add("Location is off.")
        }
        val body = buildString {
            append("Phone of ${prefs.userName ?: "—"}\n")
            append(if (problems.isEmpty()) "✓ Working" else "⚠ " + problems.joinToString(" ") + " Ask your admin.")
            append("\n${prefs.lastMessage ?: "Waiting for calls"}\nLast checked: $last")
            if (prefs.locationEnabled) {
                append("\n\nThis phone's location is shared with the CRM during working hours (${hhmm(prefs.locationStart)}–${hhmm(prefs.locationEnd)}), never outside them.")
            }
        }
        root.addView(card("Status", body) {
            addView(button("Send now", primary = false) {
                Sync.soon(this@MainActivity, 0)
                toastText("Checking for new calls…")
            })
        })
        root.addView(card("Settings are locked", "Only an admin can change them.") {
            addView(button("Admin settings", primary = false) { askUnlockCode() })
        })
    }

    /** Open for an admin (after the pairing code or an unlock code) until the time runs out or Lock now. */
    private fun renderSetup() {
        val until = DateFormat.getTimeInstance(DateFormat.SHORT).format(Date(prefs.unlockedUntil))
        root.addView(text("Admin settings open until $until.", 13f, color = GREY).apply { setPadding(0, 0, 0, dp(12)) })

        val hasAccess = Permissions.granted(this)
        root.addView(card("1. Call access", if (hasAccess) "✓ Allowed" else "Needed to see which calls were made and received, and to record them.") {
            if (!hasAccess) addView(button("Allow call access") { askPermissions() })
        })

        val smsOn = Permissions.sms(this)
        root.addView(card(
            "Text messages",
            (if (smsOn) "✓ Allowed\n" else "") +
                "Text messages with numbers that are clients in the CRM are sent there, so managers can read them. Other texts (banks, codes, family) stay on the phone. Tell the agent before turning this on.",
        ) {
            if (!smsOn) addView(button("Allow text messages") { requestPermissions(arrayOf(Manifest.permission.READ_SMS), 2) })
        })

        val locAccess = PhoneLocation.access(this)
        root.addView(card(
            "Location during working hours",
            (when (locAccess) {
                "on" -> "✓ Allowed all the time\n"
                "background_off" -> "Allowed only while the app is open. Choose \"Allow all the time\".\n"
                else -> ""
            }) + "When an admin turns it on in the CRM, the phone's position is sent every 15 minutes during working hours only, to check field visits. Tell the agent before allowing this." +
                (if (prefs.locationEnabled) "" else "\nTurned off in the CRM at the moment."),
        ) {
            if (locAccess == "off") {
                addView(button("Allow location") {
                    requestPermissions(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION), 3)
                })
            } else if (locAccess == "background_off") {
                addView(button("Allow all the time") { requestPermissions(arrayOf(Manifest.permission.ACCESS_BACKGROUND_LOCATION), 4) })
            }
        })

        val recorderOn = CallRecorderService.isOn(this)
        val source = CallRecorderService.SOURCES[prefs.audioSource] ?: "Automatic"
        root.addView(card(
            "2. Call recording",
            if (recorderOn) "✓ On: LSRE Calls records every call itself.\nSound source: $source" +
                (prefs.lastRecordingInfo?.let { "\n$it" } ?: "") +
                (prefs.lastRecorderError?.let { "\n⚠ $it" } ?: "")
            else "Turn on LSRE Calls under Accessibility → Installed apps (or Downloaded apps). If it is greyed out, tap App info → ⋮ → Allow restricted settings, then try again.",
        ) {
            if (!recorderOn) {
                addView(button("Turn on call recording") { startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)) })
                addView(button("App info", primary = false) {
                    startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName")))
                })
            } else {
                addView(text("After a test call, listen to it in the CRM. If the client is faint or missing, change the sound source and test again.", 13f, color = GREY).apply { setPadding(0, dp(6), 0, 0) })
                addView(button("Change sound source", primary = false) { nextSource() })
            }
        })

        // Phones whose own Phone app saves recordings as files (Samsung outside the UAE, Xiaomi's own Phone app).
        val folder = prefs.folderUri
        root.addView(card("Or: the phone's own recordings", folder?.let { "✓ ${folderName(it)}" } ?: "Only if this phone's Phone app saves call recordings as files. Samsung: Recordings → Call. Xiaomi: MIUI → sound_recorder → call_rec.") {
            addView(button(if (folder == null) "Choose folder" else "Change folder", primary = false) { chooseFolder() })
        })

        val pm = getSystemService(PowerManager::class.java)
        val unrestricted = pm.isIgnoringBatteryOptimizations(packageName)
        root.addView(card("3. Run in the background", if (unrestricted) "✓ Allowed" else "So calls are sent even when the app is closed.") {
            if (!unrestricted) addView(button("Allow") { askBattery() })
        })

        root.addView(card("Paired", "✓ Phone of ${prefs.userName ?: "—"}") {
            addView(button("Unpair this phone", primary = false) {
                prefs.unpair()
                prefs.unlockedUntil = 0
                render()
            })
        })
        root.addView(button("Done, lock the app") {
            prefs.unlockedUntil = 0
            render()
        })
    }

    private fun pair(url: String, code: String) {
        if (code.isBlank()) return toastText("Type the admin code from the CRM.")
        prefs.crmUrl = url.ifBlank { Prefs.DEFAULT_CRM }
        val name = "${Build.MANUFACTURER.replaceFirstChar { it.uppercase() }} ${Build.MODEL}"
        Thread {
            val result = runCatching { CrmApi(prefs.crmUrl, null).pair(code.trim(), name) }
            runOnUiThread {
                result.onSuccess {
                    prefs.token = it.getString("token")
                    prefs.userName = it.optString("userName")
                    prefs.since = System.currentTimeMillis() - 60 * 60_000 // calls from the last hour too
                    prefs.lastMessage = null
                    prefs.unlockedUntil = System.currentTimeMillis() + SETUP_MS // open for the admin to finish, then locks
                    Sync.schedule(this)
                    Sync.soon(this, 0)
                    render()
                }.onFailure {
                    val e = it as? CrmApi.HttpError
                    toastText(if (e?.status == 400) "That code is wrong or expired. Get a new one in the CRM." else "Could not reach the CRM. Check the internet connection.")
                }
            }
        }.start()
    }

    /** An admin types the unlock code made for this phone in the CRM (Calls → Unlock code). */
    private fun askUnlockCode() {
        val field = input("Unlock code from the CRM", "", InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS)
        val box = LinearLayout(this).apply {
            setPadding(dp(20), dp(8), dp(20), 0)
            addView(field)
        }
        android.app.AlertDialog.Builder(this)
            .setTitle("Admin settings")
            .setMessage("In the CRM open Calls → Manage phones → Unlock code for this phone.")
            .setView(box)
            .setNegativeButton("Cancel", null)
            .setPositiveButton("Unlock") { _, _ -> unlock(field.text.toString()) }
            .show()
    }

    private fun unlock(code: String) {
        if (code.isBlank()) return
        Thread {
            val result = runCatching { CrmApi(prefs.crmUrl, prefs.token).unlock(code.trim()) }
            runOnUiThread {
                result.onSuccess {
                    prefs.unlockedUntil = System.currentTimeMillis() + SETUP_MS
                    render()
                }.onFailure {
                    val e = it as? CrmApi.HttpError
                    toastText(if (e?.status == 400) "Wrong or expired unlock code." else "Could not reach the CRM.")
                }
            }
        }.start()
    }

    private fun nextSource() {
        val keys = CallRecorderService.SOURCES.keys.toList()
        prefs.audioSource = keys[(keys.indexOf(prefs.audioSource) + 1) % keys.size]
        prefs.lastRecorderError = null
        render()
    }

    private fun askPermissions() {
        val list = (Permissions.needed + Manifest.permission.READ_SMS).toMutableList()
        if (Build.VERSION.SDK_INT >= 33) list += Manifest.permission.POST_NOTIFICATIONS
        requestPermissions(list.toTypedArray(), 1)
    }

    @Deprecated("Activity result API kept simple on purpose")
    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        render()
    }

    private fun chooseFolder() {
        @Suppress("DEPRECATION")
        startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).addFlags(Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION), 2)
    }

    @Deprecated("Activity result API kept simple on purpose")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        val uri = data?.data
        if (requestCode == 2 && resultCode == RESULT_OK && uri != null) {
            contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
            prefs.folderUri = uri.toString()
            render()
        }
    }

    private fun askBattery() {
        @Suppress("BatteryLife")
        startActivity(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:$packageName")))
    }

    private fun folderName(uri: String) = runCatching {
        DocumentsContract.getTreeDocumentId(Uri.parse(uri)).substringAfter(':').ifEmpty { "Internal storage" }
    }.getOrDefault("Chosen folder")

    // ---- Small view helpers --------------------------------------------------------------------------------

    private fun hhmm(min: Int) = "%02d:%02d".format((min / 60) % 24, min % 60)

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

    private fun text(s: String, size: Float, bold: Boolean = false, color: Int = INK) = TextView(this).apply {
        text = s
        textSize = size
        setTextColor(color)
        if (bold) typeface = Typeface.DEFAULT_BOLD
    }

    private fun card(title: String, body: String, content: LinearLayout.() -> Unit) = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(dp(16), dp(14), dp(16), dp(14))
        background = GradientDrawable().apply {
            setColor(Color.WHITE)
            cornerRadius = dp(12).toFloat()
            setStroke(dp(1), Color.parseColor("#E4E4E7"))
        }
        layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { bottomMargin = dp(12) }
        addView(text(title, 16f, bold = true))
        addView(text(body, 14f, color = GREY).apply { setPadding(0, dp(4), 0, 0) })
        content()
    }

    private fun button(label: String, primary: Boolean = true, onClick: () -> Unit) = Button(this).apply {
        text = label
        isAllCaps = false
        setTextColor(if (primary) Color.WHITE else INK)
        background = GradientDrawable().apply {
            setColor(if (primary) INK else Color.WHITE)
            cornerRadius = dp(8).toFloat()
            if (!primary) setStroke(dp(1), Color.parseColor("#D4D4D8"))
        }
        layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(44)).apply { topMargin = dp(12) }
        setOnClickListener { onClick() }
    }

    private fun input(hint: String, value: String, type: Int) = EditText(this).apply {
        this.hint = hint
        setText(value)
        inputType = type
        setSingleLine()
        layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(8) }
    }

    private fun toastText(s: String) = android.widget.Toast.makeText(this, s, android.widget.Toast.LENGTH_LONG).show()

    companion object {
        private val INK = Color.parseColor("#18181B")
        private val GREY = Color.parseColor("#52525B")
        private const val SETUP_MS = 15 * 60_000L
    }
}

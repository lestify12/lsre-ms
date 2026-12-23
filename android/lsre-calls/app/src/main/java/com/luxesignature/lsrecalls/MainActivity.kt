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

/** Setup in four steps: call access, the recordings folder, pairing with the CRM, running in the background. */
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
        root.addView(text("Sends your client calls and their recordings to the CRM.", 14f, color = GREY).apply { setPadding(0, dp(4), 0, dp(16)) })

        val hasAccess = Permissions.granted(this)
        root.addView(card("1. Call access", if (hasAccess) "✓ Allowed" else "Needed to see which calls you made and received.") {
            if (!hasAccess) addView(button("Allow call access") { askPermissions() })
        })

        val folder = prefs.folderUri
        val locked = prefs.locked
        root.addView(card("2. Recordings folder", folder?.let { "✓ ${folderName(it)}" } ?: "Choose where your phone saves call recordings. Samsung: Recordings → Call. Xiaomi: MIUI → sound_recorder → call_rec.") {
            if (!locked) addView(button(if (folder == null) "Choose folder" else "Change folder", primary = folder == null) { chooseFolder() })
        })

        root.addView(card("3. Pair with the CRM", if (prefs.paired) "✓ Paired as ${prefs.userName}" else "In the CRM open Calls → Get a pairing code.") {
            if (prefs.paired && locked) {
                addView(text("Settings are locked. Only an admin can change them.", 13f, color = GREY).apply { setPadding(0, dp(6), 0, 0) })
                addView(button("Admin settings", primary = false) { askUnlockCode() })
            } else if (prefs.paired) {
                val until = DateFormat.getTimeInstance(DateFormat.SHORT).format(Date(prefs.unlockedUntil))
                addView(text("Admin settings open until $until.", 13f, color = GREY).apply { setPadding(0, dp(6), 0, 0) })
                addView(button("Unpair this phone", primary = false) {
                    prefs.unpair()
                    prefs.unlockedUntil = 0
                    render()
                })
                addView(button("Lock now") {
                    prefs.unlockedUntil = 0
                    render()
                })
            } else {
                val url = input("CRM address", prefs.crmUrl, InputType.TYPE_TEXT_VARIATION_URI)
                val code = input("Pairing code", "", InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS)
                addView(url)
                addView(code)
                addView(button("Pair") { pair(url.text.toString(), code.text.toString()) })
            }
        })

        val pm = getSystemService(PowerManager::class.java)
        val unrestricted = pm.isIgnoringBatteryOptimizations(packageName)
        root.addView(card("4. Run in the background", if (unrestricted) "✓ Allowed" else "So calls are sent even when the app is closed.") {
            if (!unrestricted) addView(button("Allow") { askBattery() })
        })

        if (prefs.paired) {
            val last = if (prefs.lastSync > 0) DateFormat.getDateTimeInstance(DateFormat.MEDIUM, DateFormat.SHORT).format(Date(prefs.lastSync)) else "never"
            root.addView(card("Status", "${prefs.lastMessage ?: "Waiting for calls"}\nLast checked: $last") {
                addView(button("Send now", primary = false) {
                    Sync.soon(this@MainActivity, 0)
                    toastText("Checking for new calls…")
                })
            })
        }
        root.addView(text("Tell every client at the start that the call is recorded.", 13f, color = GREY).apply {
            setPadding(0, dp(8), 0, 0)
            gravity = Gravity.CENTER
        })
    }

    private fun pair(url: String, code: String) {
        if (code.isBlank()) return toastText("Type the pairing code from the CRM.")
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
                    prefs.unlockedUntil = 0 // locked from now on
                    Sync.schedule(this)
                    Sync.soon(this, 0)
                    render()
                }.onFailure {
                    val e = it as? CrmApi.HttpError
                    toastText(if (e?.status == 400) "That code is wrong or expired. Get a new one in the CRM." else "Could not reach the CRM. Check the address and your connection.")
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
            .setMessage("In the CRM open Calls → Paired phones → Unlock code for this phone.")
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
                    prefs.unlockedUntil = System.currentTimeMillis() + 10 * 60_000
                    render()
                }.onFailure {
                    val e = it as? CrmApi.HttpError
                    toastText(if (e?.status == 400) "Wrong or expired unlock code." else "Could not reach the CRM.")
                }
            }
        }.start()
    }

    private fun askPermissions() {
        val list = Permissions.needed.toMutableList()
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
    }
}

package com.luxesignature.lsrecalls

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager

object Permissions {
    val needed = arrayOf(Manifest.permission.READ_CALL_LOG, Manifest.permission.READ_PHONE_STATE, Manifest.permission.RECORD_AUDIO)

    fun granted(context: Context) = needed.all { context.checkSelfPermission(it) == PackageManager.PERMISSION_GRANTED }

    /** Reading text messages is asked for separately, so calls keep working without it. */
    fun sms(context: Context) = context.checkSelfPermission(Manifest.permission.READ_SMS) == PackageManager.PERMISSION_GRANTED
}

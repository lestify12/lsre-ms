package com.luxesignature.lsrecalls

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationManager
import android.os.Build
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withTimeoutOrNull
import java.time.ZoneId
import java.time.ZonedDateTime
import kotlin.coroutines.resume

/**
 * Location + Guard: the phone's position, only during the working hours the CRM sends (Dubai time), and only once
 * an admin has turned it on. Nothing is read or sent outside those hours.
 */
object PhoneLocation {
    private val DUBAI: ZoneId = ZoneId.of("Asia/Dubai")

    fun foreground(context: Context) =
        context.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED ||
            context.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED

    fun background(context: Context) =
        context.checkSelfPermission(Manifest.permission.ACCESS_BACKGROUND_LOCATION) == PackageManager.PERMISSION_GRANTED

    /** What the app tells the CRM: on, off, or only while the app is open. */
    fun access(context: Context) = when {
        !foreground(context) -> "off"
        !background(context) -> "background_off"
        else -> "on"
    }

    fun inWorkHours(prefs: Prefs, now: ZonedDateTime = ZonedDateTime.now(DUBAI)): Boolean {
        if (!prefs.locationEnabled) return false
        val minute = now.hour * 60 + now.minute
        return now.dayOfWeek.value in prefs.locationDays && minute >= prefs.locationStart && minute < prefs.locationEnd
    }

    /** The phone's position now (a fresh fix, or one from the last 5 minutes); null if there is none. */
    suspend fun current(context: Context): Location? {
        if (!foreground(context)) return null
        val lm = context.getSystemService(LocationManager::class.java) ?: return null
        val providers = listOf(LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER).filter { runCatching { lm.isProviderEnabled(it) }.getOrDefault(false) }
        if (providers.isEmpty()) return null
        if (Build.VERSION.SDK_INT >= 30) {
            for (provider in providers) {
                val fix = withTimeoutOrNull(30_000) {
                    suspendCancellableCoroutine<Location?> { cont ->
                        try {
                            lm.getCurrentLocation(provider, null, context.mainExecutor) { cont.resume(it) }
                        } catch (e: SecurityException) {
                            cont.resume(null)
                        }
                    }
                }
                if (fix != null) return fix
            }
        }
        return try {
            providers
                .mapNotNull { lm.getLastKnownLocation(it) }
                .filter { System.currentTimeMillis() - it.time < 5 * 60_000 }
                .maxByOrNull { it.time }
        } catch (e: SecurityException) {
            null
        }
    }

    /** True when the position came from a fake-location app. */
    @Suppress("DEPRECATION")
    fun isMock(location: Location) = if (Build.VERSION.SDK_INT >= 31) location.isMock else location.isFromMockProvider
}

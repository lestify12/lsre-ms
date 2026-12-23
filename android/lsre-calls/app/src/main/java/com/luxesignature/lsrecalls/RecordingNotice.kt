package com.luxesignature.lsrecalls

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder

/**
 * A "Recording call" notification for the length of a call. Android hands real microphone sound only to apps in the
 * foreground; this foreground service (type microphone) is what makes LSRE Calls count as one while it records.
 */
class RecordingNotice : Service() {
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(CHANNEL, "Call recording", NotificationManager.IMPORTANCE_LOW))
        val n = Notification.Builder(this, CHANNEL)
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setContentTitle("Recording call")
            .setContentText("LSRE Calls sends this call to the CRM.")
            .setOngoing(true)
            .build()
        runCatching {
            if (Build.VERSION.SDK_INT >= 29) startForeground(ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)
            else startForeground(ID, n)
        }.onFailure {
            Prefs(this).lastRecorderError = "Could not show the recording notice (${it.javaClass.simpleName})"
            stopSelf()
        }
        return START_NOT_STICKY
    }

    companion object {
        private const val CHANNEL = "recording"
        private const val ID = 7

        fun start(context: Context) {
            runCatching { context.startForegroundService(Intent(context, RecordingNotice::class.java)) }
                .onFailure { Prefs(context).lastRecorderError = "Could not start recording mode (${it.javaClass.simpleName})" }
        }

        fun stop(context: Context) {
            runCatching { context.stopService(Intent(context, RecordingNotice::class.java)) }
        }
    }
}

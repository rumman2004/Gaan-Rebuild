package expo.modules.gaanaudio

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationCompat

internal object GaanDownloadBus {
  @Volatile var active: Boolean = false
  @Volatile var subtitle: String = "Downloading offline tracks"
  @Volatile var service: GaanDownloadService? = null
}

/**
 * Data-sync foreground service keeping active offline downloads alive while the app
 * is backgrounded or the screen is locked on Android.
 */
class GaanDownloadService : Service() {
  companion object {
    const val CHANNEL_ID = "gaan_offline_downloads"
    const val NOTIFICATION_ID = 4110
    const val ACTION_START = "expo.modules.gaanaudio.ACTION_DOWNLOAD_START"
    const val ACTION_STOP = "expo.modules.gaanaudio.ACTION_DOWNLOAD_STOP"
    const val EXTRA_TITLE = "title"
    private const val WAKELOCK_TIMEOUT_MS = 15 * 60 * 1000L
  }

  private var wakeLock: PowerManager.WakeLock? = null

  override fun onCreate() {
    super.onCreate()
    GaanDownloadBus.service = this
    ensureChannel()
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_STOP || !GaanDownloadBus.active) {
      shutdownForeground()
      return START_NOT_STICKY
    }
    val extraTitle = intent?.getStringExtra(EXTRA_TITLE)
    if (!extraTitle.isNullOrBlank()) {
      GaanDownloadBus.subtitle = extraTitle
    }
    acquireWakeLock()
    postNotification()
    return START_NOT_STICKY
  }

  override fun onTimeout(startId: Int, fgsType: Int) {
    // Android 15+ enforces a time budget on dataSync foreground services; stop cleanly on timeout.
    GaanDownloadBus.active = false
    shutdownForeground()
    super.onTimeout(startId, fgsType)
  }

  override fun onDestroy() {
    releaseWakeLock()
    GaanDownloadBus.service = null
    super.onDestroy()
  }

  override fun onBind(intent: Intent?): IBinder? = null

  private fun shutdownForeground() {
    releaseWakeLock()
    stopForeground(STOP_FOREGROUND_REMOVE)
    stopSelf()
  }

  private fun acquireWakeLock() {
    try {
      val wl = wakeLock ?: (getSystemService(Context.POWER_SERVICE) as? PowerManager)
        ?.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "GAAN::DownloadWakeLock")
        ?.apply { setReferenceCounted(false) }
      wakeLock = wl
      wl?.acquire(WAKELOCK_TIMEOUT_MS)
    } catch (_: Throwable) {}
  }

  private fun releaseWakeLock() {
    try {
      if (wakeLock?.isHeld == true) {
        wakeLock?.release()
      }
    } catch (_: Throwable) {}
  }

  fun postNotification() {
    val launchIntent = packageManager.getLaunchIntentForPackage(packageName)
    val contentIntent = launchIntent?.let {
      PendingIntent.getActivity(
        this,
        1,
        it,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      )
    }
    val notification: Notification = NotificationCompat.Builder(this, CHANNEL_ID)
      .setContentTitle("Downloading audio offline")
      .setContentText(GaanDownloadBus.subtitle.ifBlank { "Downloading offline tracks" })
      .setSmallIcon(applicationInfo.icon)
      .setContentIntent(contentIntent)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setPriority(NotificationCompat.PRIORITY_LOW)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .build()

    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
      } else {
        startForeground(NOTIFICATION_ID, notification)
      }
    } catch (_: Throwable) {
      val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      nm.notify(NOTIFICATION_ID, notification)
    }
  }

  private fun ensureChannel() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      if (nm.getNotificationChannel(CHANNEL_ID) == null) {
        val channel = NotificationChannel(CHANNEL_ID, "GAAN Downloads", NotificationManager.IMPORTANCE_LOW)
        channel.setShowBadge(false)
        channel.lockscreenVisibility = Notification.VISIBILITY_PUBLIC
        nm.createNotificationChannel(channel)
      }
    }
  }
}

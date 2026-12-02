package expo.modules.gaanaudio

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.Build
import android.os.IBinder
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.support.v4.media.MediaMetadataCompat
import android.support.v4.media.session.MediaSessionCompat
import android.support.v4.media.session.PlaybackStateCompat
import androidx.core.app.NotificationCompat
import androidx.media.app.NotificationCompat.MediaStyle
import androidx.media.session.MediaButtonReceiver
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.net.URL
import java.util.concurrent.Executors

internal object GaanMediaBus {
  @Volatile var onRemoteAction: ((String, Double?) -> Unit)? = null
  @Volatile var service: GaanPlaybackService? = null

  @Volatile var title: String? = null
  @Volatile var artist: String = ""
  @Volatile var album: String = "GAAN"
  @Volatile var artworkUri: String? = null
  @Volatile var durationSec: Double = 0.0
  @Volatile var playing: Boolean = false
  @Volatile var positionSec: Double = 0.0
  @Volatile var playbackLeaseDeadlineElapsed: Long = 0L
  @Volatile var playbackLeaseEpoch: Long = -1L
  @Volatile var onPlaybackLeaseExpired: ((Long) -> Unit)? = null

  fun emitAction(action: String, seekTime: Double? = null) {
    onRemoteAction?.invoke(action, seekTime)
  }
}

class GaanPlaybackService : Service() {
  companion object {
    const val CHANNEL_ID = "gaan_media_playback"
    const val NOTIFICATION_ID = 4109
    const val ACTION_UPDATE = "expo.modules.gaanaudio.ACTION_UPDATE"
    const val ACTION_STOP = "expo.modules.gaanaudio.ACTION_STOP"
  }

  private var mediaSession: MediaSessionCompat? = null
  private val io = Executors.newSingleThreadExecutor()
  private var lastArtworkUri: String? = null
  private var cachedArtwork: Bitmap? = null
  private val mainHandler = Handler(Looper.getMainLooper())
  private var leaseExpiryRunnable: Runnable? = null

  override fun onCreate() {
    super.onCreate()
    GaanMediaBus.service = this
    ensureChannel()

    mediaSession = MediaSessionCompat(this, "GaanMediaSession").apply {
      setCallback(object : MediaSessionCompat.Callback() {
        override fun onPlay() {
          GaanMediaBus.emitAction("play")
        }

        override fun onPause() {
          GaanMediaBus.emitAction("pause")
        }

        override fun onSkipToNext() {
          GaanMediaBus.emitAction("next")
        }

        override fun onSkipToPrevious() {
          GaanMediaBus.emitAction("previous")
        }

        override fun onStop() {
          GaanMediaBus.emitAction("stop")
          stopSelf()
        }

        override fun onSeekTo(pos: Long) {
          GaanMediaBus.emitAction("seek", pos / 1000.0)
        }
      })
      isActive = true
    }
    if (GaanMediaBus.playbackLeaseDeadlineElapsed > 0L) {
      schedulePlaybackLeaseExpiry(GaanMediaBus.playbackLeaseDeadlineElapsed, GaanMediaBus.playbackLeaseEpoch)
    }
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent != null) {
      if (intent.action == ACTION_STOP) {
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
        return START_NOT_STICKY
      }
      MediaButtonReceiver.handleIntent(mediaSession, intent)
    }
    refreshNotification()
    return START_STICKY
  }

  override fun onDestroy() {
    leaseExpiryRunnable?.let(mainHandler::removeCallbacks)
    leaseExpiryRunnable = null
    mainHandler.removeCallbacksAndMessages(null)
    GaanMediaBus.service = null
    mediaSession?.isActive = false
    mediaSession?.release()
    mediaSession = null
    io.shutdownNow()
    super.onDestroy()
  }

  override fun onBind(intent: Intent?): IBinder? = null

  fun refreshNotification() {
    val title = GaanMediaBus.title
    if (title == null) {
      stopForeground(STOP_FOREGROUND_REMOVE)
      return
    }

    fun schedulePlaybackLeaseExpiry(deadlineElapsed: Long, ownerEpoch: Long) {
      mainHandler.post {
        leaseExpiryRunnable?.let(mainHandler::removeCallbacks)
        val expired = Runnable {
          if (GaanMediaBus.playbackLeaseDeadlineElapsed == deadlineElapsed &&
            GaanMediaBus.playbackLeaseEpoch == ownerEpoch && deadlineElapsed <= SystemClock.elapsedRealtime()) {
            GaanMediaBus.onPlaybackLeaseExpired?.invoke(ownerEpoch)
          } else if (GaanMediaBus.playbackLeaseDeadlineElapsed == deadlineElapsed &&
            GaanMediaBus.playbackLeaseEpoch == ownerEpoch) {
            schedulePlaybackLeaseExpiry(deadlineElapsed, ownerEpoch)
          }
        }
        leaseExpiryRunnable = expired
        mainHandler.postDelayed(expired, (deadlineElapsed - SystemClock.elapsedRealtime()).coerceAtLeast(1L))
      }
    }

    fun clearPlaybackLeaseExpiry() {
      mainHandler.post {
        leaseExpiryRunnable?.let(mainHandler::removeCallbacks)
        leaseExpiryRunnable = null
      }
    }
    val uri = GaanMediaBus.artworkUri
    if (uri != lastArtworkUri) {
      lastArtworkUri = uri
      cachedArtwork = null
      if (!uri.isNullOrBlank()) {
        io.execute {
          val bmp = loadBitmap(uri)
          if (lastArtworkUri == uri && bmp != null) {
            cachedArtwork = bmp
            postSessionAndNotification()
          }
        }
      }
    }
    postSessionAndNotification()
  }

  private fun postSessionAndNotification() {
    val session = mediaSession ?: return
    val title = GaanMediaBus.title ?: return
    val durationMs = (GaanMediaBus.durationSec * 1000.0).toLong().coerceAtLeast(0L)
    val posMs = (GaanMediaBus.positionSec * 1000.0).toLong().coerceAtLeast(0L)

    val metaBuilder = MediaMetadataCompat.Builder()
      .putString(MediaMetadataCompat.METADATA_KEY_TITLE, title)
      .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, GaanMediaBus.artist)
      .putString(MediaMetadataCompat.METADATA_KEY_ALBUM, GaanMediaBus.album)
      .putLong(MediaMetadataCompat.METADATA_KEY_DURATION, durationMs)
    cachedArtwork?.let {
      metaBuilder.putBitmap(MediaMetadataCompat.METADATA_KEY_ART, it)
      metaBuilder.putBitmap(MediaMetadataCompat.METADATA_KEY_ALBUM_ART, it)
    }
    session.setMetadata(metaBuilder.build())

    val pbState = if (GaanMediaBus.playing) PlaybackStateCompat.STATE_PLAYING else PlaybackStateCompat.STATE_PAUSED
    val actions = PlaybackStateCompat.ACTION_PLAY or
      PlaybackStateCompat.ACTION_PAUSE or
      PlaybackStateCompat.ACTION_PLAY_PAUSE or
      PlaybackStateCompat.ACTION_SKIP_TO_NEXT or
      PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS or
      PlaybackStateCompat.ACTION_SEEK_TO or
      PlaybackStateCompat.ACTION_STOP
    session.setPlaybackState(
      PlaybackStateCompat.Builder()
        .setActions(actions)
        .setState(pbState, posMs, if (GaanMediaBus.playing) 1.0f else 0.0f)
        .build()
    )

    val launchIntent = packageManager.getLaunchIntentForPackage(packageName)
    val contentIntent = launchIntent?.let {
      PendingIntent.getActivity(
        this,
        0,
        it,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      )
    }

    val prevIntent = MediaButtonReceiver.buildMediaButtonPendingIntent(this, PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS)
    val playPauseIntent = MediaButtonReceiver.buildMediaButtonPendingIntent(
      this,
      if (GaanMediaBus.playing) PlaybackStateCompat.ACTION_PAUSE else PlaybackStateCompat.ACTION_PLAY
    )
    val nextIntent = MediaButtonReceiver.buildMediaButtonPendingIntent(this, PlaybackStateCompat.ACTION_SKIP_TO_NEXT)

    val notification: Notification = NotificationCompat.Builder(this, CHANNEL_ID)
      .setContentTitle(title)
      .setContentText(GaanMediaBus.artist)
      .setSubText(GaanMediaBus.album)
      .setSmallIcon(applicationInfo.icon)
      .setLargeIcon(cachedArtwork)
      .setContentIntent(contentIntent)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setOngoing(GaanMediaBus.playing)
      .setOnlyAlertOnce(true)
      .addAction(android.R.drawable.ic_media_previous, "Previous", prevIntent)
      .addAction(
        if (GaanMediaBus.playing) android.R.drawable.ic_media_pause else android.R.drawable.ic_media_play,
        if (GaanMediaBus.playing) "Pause" else "Play",
        playPauseIntent
      )
      .addAction(android.R.drawable.ic_media_next, "Next", nextIntent)
      .setStyle(
        MediaStyle()
          .setMediaSession(session.sessionToken)
          .setShowActionsInCompactView(0, 1, 2)
      )
      .build()

    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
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
        val channel = NotificationChannel(CHANNEL_ID, "GAAN Playback", NotificationManager.IMPORTANCE_LOW)
        channel.setShowBadge(false)
        channel.lockscreenVisibility = Notification.VISIBILITY_PUBLIC
        nm.createNotificationChannel(channel)
      }
    }
  }

  private fun loadBitmap(uri: String): Bitmap? {
    return try {
      if (uri.startsWith("http://") || uri.startsWith("https://")) {
        val client = OkHttpClient()
        val req = Request.Builder().url(uri).build()
        client.newCall(req).execute().use { res ->
          val bytes = res.body?.bytes() ?: return null
          BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
        }
      } else if (uri.startsWith("file://")) {
        val f = File(URL(uri).path)
        if (f.exists()) BitmapFactory.decodeFile(f.absolutePath) else null
      } else {
        BitmapFactory.decodeFile(uri)
      }
    } catch (_: Throwable) {
      null
    }
  }
}

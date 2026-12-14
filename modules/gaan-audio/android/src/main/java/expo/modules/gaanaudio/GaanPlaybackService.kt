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
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import android.os.Build
import android.os.IBinder
import android.os.Handler
import android.os.Looper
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

  override fun onCreate() {
    super.onCreate()
    GaanMediaBus.service = this
    ensureChannel()
    cachedArtwork = brandedArtwork(null)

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

    val uri = GaanMediaBus.artworkUri
    if (uri != lastArtworkUri) {
      lastArtworkUri = uri
      cachedArtwork = brandedArtwork(null)
      if (!uri.isNullOrBlank()) {
        io.execute {
          val bmp = loadBitmap(uri)
          if (lastArtworkUri == uri && bmp != null) {
            cachedArtwork = brandedArtwork(bmp)
            if (bmp !== cachedArtwork && !bmp.isRecycled) bmp.recycle()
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

  private fun brandedArtwork(source: Bitmap?): Bitmap {
    val maxDimension = 640
    val base = if (source == null) {
      Bitmap.createBitmap(512, 512, Bitmap.Config.ARGB_8888).apply {
        eraseColor(Color.rgb(31, 20, 35))
      }
    } else {
      val scale = minOf(1f, maxDimension.toFloat() / maxOf(source.width, source.height))
      if (scale < 1f) {
        Bitmap.createScaledBitmap(
          source,
          (source.width * scale).toInt().coerceAtLeast(1),
          (source.height * scale).toInt().coerceAtLeast(1),
          true
        )
      } else {
        source
      }
    }
    val output = base.copy(Bitmap.Config.ARGB_8888, true)
    if (base !== source && base !== output && !base.isRecycled) base.recycle()

    val canvas = Canvas(output)
    // Keep the brand badge inside the artwork's center crop: media notifications
    // commonly crop square artwork into a wide card, trimming the top and bottom.
    val shortSide = minOf(output.width, output.height).toFloat()
    val inset = shortSide * 0.04f
    val badgeHeight = shortSide * 0.14f
    val logoSize = badgeHeight * 0.78f
    val textPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      color = Color.WHITE
      textSize = badgeHeight * 0.5f
      typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
    }
    val label = "GAAN"
    val badgeWidth = inset * 2.2f + logoSize + inset * 0.22f + textPaint.measureText(label)
    val badge = RectF(
      output.width - badgeWidth - inset,
      output.height / 2f - badgeHeight / 2f,
      output.width - inset,
      output.height / 2f + badgeHeight / 2f
    )
    val badgePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.argb(178, 0, 0, 0) }
    canvas.drawRoundRect(badge, badgeHeight / 2, badgeHeight / 2, badgePaint)

    val logo = BitmapFactory.decodeResource(resources, R.drawable.gaan_logo)
    if (logo != null) {
      val logoRect = RectF(
        badge.left + inset,
        badge.centerY() - logoSize / 2,
        badge.left + inset + logoSize,
        badge.centerY() + logoSize / 2
      )
      canvas.drawBitmap(logo, null, logoRect, Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG))
      logo.recycle()
    }
    canvas.drawText(label, badge.left + inset + logoSize + inset * 0.22f,
      badge.centerY() - (textPaint.ascent() + textPaint.descent()) / 2, textPaint)
    return output
  }
}

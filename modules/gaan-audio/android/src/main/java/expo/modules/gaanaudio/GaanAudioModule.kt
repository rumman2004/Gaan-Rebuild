package expo.modules.gaanaudio

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.media.MediaMetadataRetriever
import android.media.MediaPlayer
import android.media.audiofx.DynamicsProcessing
import android.media.audiofx.Equalizer
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Base64
import android.webkit.CookieManager
import androidx.annotation.OptIn
import androidx.core.content.ContextCompat
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.audio.AudioSink
import androidx.media3.exoplayer.audio.DefaultAudioSink
import androidx.media3.exoplayer.audio.TeeAudioProcessor
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.net.URL
import java.util.concurrent.TimeUnit
import kotlin.math.max
import kotlin.math.pow

@OptIn(UnstableApi::class)
class GaanAudioModule : Module() {
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
  private val mainHandler = Handler(Looper.getMainLooper())
  private val okHttp = OkHttpClient.Builder()
    .connectTimeout(15, TimeUnit.SECONDS)
    .readTimeout(30, TimeUnit.SECONDS)
    .build()

  private var sessionId: Int = 0
  private var playerA: ExoPlayer? = null
  private var playerB: ExoPlayer? = null
  private val deckHeaders = mutableMapOf<String, Map<String, String>>("A" to emptyMap(), "B" to emptyMap())
  private var currentRate: Float = 1.0f
  private var skipSilenceEnabled: Boolean = false
  private var selectedDeviceId: String = ""
  @Volatile private var playbackLeaseRequired = false
  @Volatile private var playbackLeaseAccount: String? = null
  @Volatile private var playbackLeaseInstance: String? = null
  @Volatile private var playbackLeaseEpoch: Long = -1L
  @Volatile private var playbackLeaseDeadlineElapsed: Long = 0L
  private var leaseWatchdog: Runnable? = null

  private var dynamics: DynamicsProcessing? = null
  private var fallbackEq: Equalizer? = null
  private var progressRunnable: Runnable? = null
  private var deviceCallback: AudioDeviceCallback? = null

  private val eqCenters = floatArrayOf(32f, 64f, 125f, 250f, 500f, 1000f, 2000f, 4000f, 8000f, 16000f)
  private val eqCutoffs = floatArrayOf(45f, 90f, 177f, 354f, 707f, 1414f, 2828f, 5657f, 11314f, 20000f)

  override fun definition() = ModuleDefinition {
    Name("GaanAudio")

    Events("onProgress", "onEnded", "onError", "onRemoteAction", "onFftBins", "onDeviceChange", "onLeaseExpired")

    OnCreate {
      GaanMediaBus.onRemoteAction = { action, seekTime ->
        mainHandler.post {
          val payload = if (seekTime != null) mapOf("action" to action, "seekTime" to seekTime) else mapOf("action" to action)
          sendEvent("onRemoteAction", payload)
        }
      }
      GaanMediaBus.onPlaybackLeaseExpired = { epoch ->
        mainHandler.post {
          if (playbackLeaseRequired && playbackLeaseEpoch == epoch) expirePlaybackLease()
        }
      }
      initDecks()
      registerDeviceWatch()
    }

    OnDestroy {
      mainHandler.removeCallbacksAndMessages(null)
      unregisterDeviceWatch()
      GaanMediaBus.onRemoteAction = null
      GaanMediaBus.onPlaybackLeaseExpired = null
      clearPlaybackLeaseState(stopAudio = true, emitExpiry = false)
      releaseDecks()
      scope.cancel()
    }

    AsyncFunction("load") { deck: String, uri: String, headers: Map<String, String>, startSec: Double ->
      runOnMainSync {
        requirePlaybackLease()
        val player = deckFor(deck) ?: initSingleDeck(deck)
        deckHeaders[deck] = headers
        val item = MediaItem.fromUri(Uri.parse(uri))
        player.setMediaItem(item)
        if (startSec > 0) player.seekTo((startSec * 1000.0).toLong())
        player.playbackParameters = PlaybackParameters(currentRate, 1.0f)
        player.skipSilenceEnabled = skipSilenceEnabled
        player.prepare()
      }
    }

    AsyncFunction("play") { deck: String ->
      runOnMainSync {
        requirePlaybackLease()
        val p = deckFor(deck) ?: return@runOnMainSync
        p.playbackParameters = PlaybackParameters(currentRate, 1.0f)
        p.play()
        startProgressLoop()
      }
    }

    AsyncFunction("pause") { deck: String ->
      runOnMainSync {
        deckFor(deck)?.pause()
      }
    }

    AsyncFunction("stop") { deck: String ->
      runOnMainSync {
        val p = deckFor(deck) ?: return@runOnMainSync
        p.stop()
        p.clearMediaItems()
      }
    }

    AsyncFunction("setPlaybackLeaseRequired") { required: Boolean ->
      runOnMainSync {
        playbackLeaseRequired = required
        if (!required) clearPlaybackLeaseState(stopAudio = false, emitExpiry = false)
      }
    }

    AsyncFunction("setPlaybackLease") { accountId: String, instanceId: String, ownerEpoch: Double, durationMs: Double ->
      runOnMainSync {
        val epoch = ownerEpoch.toLong()
        if (ownerEpoch != epoch.toDouble() || epoch < 0L) throw IllegalArgumentException("PLAYBACK_INVALID_LEASE")
        if (playbackLeaseAccount != null && playbackLeaseAccount != accountId) {
          playbackLeaseEpoch = -1L
          playbackLeaseInstance = null
        }
        if (epoch < playbackLeaseEpoch) throw IllegalStateException("PLAYBACK_STALE_STATE")
        playbackLeaseRequired = true
        playbackLeaseAccount = accountId
        playbackLeaseInstance = instanceId
        playbackLeaseEpoch = epoch
        playbackLeaseDeadlineElapsed = SystemClock.elapsedRealtime() + durationMs.toLong().coerceAtLeast(0L)
        GaanMediaBus.playbackLeaseEpoch = epoch
        GaanMediaBus.playbackLeaseDeadlineElapsed = playbackLeaseDeadlineElapsed
        armLeaseWatchdog()
        GaanMediaBus.service?.schedulePlaybackLeaseExpiry(playbackLeaseDeadlineElapsed, epoch)
      }
    }

    AsyncFunction("clearPlaybackLease") {
      runOnMainSync { clearPlaybackLeaseState(stopAudio = true, emitExpiry = false) }
    }

    AsyncFunction("seek") { deck: String, sec: Double ->
      runOnMainSync {
        deckFor(deck)?.seekTo((sec * 1000.0).toLong().coerceAtLeast(0L))
      }
    }

    AsyncFunction("setDeckVolume") { deck: String, volume: Double ->
      runOnMainSync {
        deckFor(deck)?.volume = volume.toFloat().coerceIn(0f, 1f)
      }
    }

    AsyncFunction("setPlaybackRate") { rate: Double ->
      runOnMainSync {
        currentRate = rate.toFloat().coerceIn(0.5f, 2.0f)
        val params = PlaybackParameters(currentRate, 1.0f)
        playerA?.playbackParameters = params
        playerB?.playbackParameters = params
      }
    }

    AsyncFunction("setEq") { enabled: Boolean, gains: List<Double>, autoHeadroom: Boolean ->
      runOnMainSync {
        applyNativeEq(enabled, gains, autoHeadroom)
      }
    }

    AsyncFunction("setSkipSilence") { enabled: Boolean ->
      runOnMainSync {
        skipSilenceEnabled = enabled
        playerA?.skipSilenceEnabled = enabled
        playerB?.skipSilenceEnabled = enabled
      }
    }

    AsyncFunction("setNowPlaying") { meta: Map<String, Any?>?, playing: Boolean, position: Double ->
      mainHandler.post {
        val ctx = appContext.reactContext ?: return@post
        if (meta == null) {
          GaanMediaBus.title = null
          GaanMediaBus.playing = false
          GaanMediaBus.service?.refreshNotification()
          try {
            ctx.stopService(Intent(ctx, GaanPlaybackService::class.java))
          } catch (_: Throwable) {}
          return@post
        }
        GaanMediaBus.title = (meta["title"] as? String) ?: ""
        GaanMediaBus.artist = (meta["artist"] as? String) ?: ""
        GaanMediaBus.album = (meta["album"] as? String) ?: "GAAN"
        GaanMediaBus.artworkUri = meta["artworkUri"] as? String
        GaanMediaBus.durationSec = (meta["duration"] as? Number)?.toDouble() ?: 0.0
        GaanMediaBus.playing = playing
        GaanMediaBus.positionSec = position

        val intent = Intent(ctx, GaanPlaybackService::class.java).apply { action = GaanPlaybackService.ACTION_UPDATE }
        try {
          if (playing || GaanMediaBus.service != null) {
            ContextCompat.startForegroundService(ctx, intent)
          }
          GaanMediaBus.service?.refreshNotification()
        } catch (_: Throwable) {}
      }
    }

    AsyncFunction("getOutputDevices") {
      listOutputs()
    }

    AsyncFunction("setOutputDevice") { deviceId: String ->
      runOnMainSyncBool {
        selectedDeviceId = deviceId
        val ctx = appContext.reactContext ?: return@runOnMainSyncBool false
        val am = ctx.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val targetInfo = if (deviceId.isBlank() || deviceId == "default") {
          null
        } else {
          am.getDevices(AudioManager.GET_DEVICES_OUTPUTS).firstOrNull { it.id.toString() == deviceId }
        }
        playerA?.setPreferredAudioDevice(targetInfo)
        playerB?.setPreferredAudioDevice(targetInfo)
        true
      }
    }

    AsyncFunction("showAirPlayPicker") {
      // Android uses in-app route picker via getOutputDevices/setOutputDevice
    }

    AsyncFunction("extractMetadata") { uri: String ->
      extractMetadataNative(uri)
    }

    AsyncFunction("getCookiesForUrl") { url: String ->
      val cookieStr = CookieManager.getInstance().getCookie(url) ?: ""
      val map = mutableMapOf<String, String>()
      for (part in cookieStr.split(";")) {
        val eq = part.indexOf('=')
        if (eq > 0) {
          val k = part.substring(0, eq).trim()
          val v = part.substring(eq + 1).trim()
          if (k.isNotEmpty()) map[k] = v
        }
      }
      map
    }

    AsyncFunction("clearWebCookies") { _: String ->
      mainHandler.post {
        try {
          CookieManager.getInstance().removeAllCookies(null)
          CookieManager.getInstance().flush()
        } catch (_: Throwable) {}
      }
    }

    AsyncFunction("playToneBurst") { assetUri: String ->
      try {
        val ctx = appContext.reactContext ?: return@AsyncFunction
        val mp = MediaPlayer()
        val parsed = Uri.parse(assetUri)
        if (parsed.scheme == "http" || parsed.scheme == "https") {
          mp.setDataSource(assetUri)
        } else {
          mp.setDataSource(ctx, parsed)
        }
        mp.setOnPreparedListener { it.start() }
        mp.setOnCompletionListener { it.release() }
        mp.setOnErrorListener { player, _, _ -> player.release(); true }
        mp.prepareAsync()
      } catch (_: Throwable) {}
    }

    AsyncFunction("sampleImageRgba") { uri: String, size: Int ->
      sampleImageRgbaNative(uri, size.coerceIn(16, 128))
    }

    AsyncFunction("analyzeTrackUri") { uri: String, headers: Map<String, String>, durationSec: Double ->
      val ctx = appContext.reactContext ?: return@AsyncFunction null
      GaanAudioAnalyzer.analyzeUri(ctx, uri, headers, durationSec)
    }
  }

  private fun runOnMainSync(block: () -> Unit) {
    if (Looper.myLooper() == Looper.getMainLooper()) {
      block()
      return
    }
    var thrown: Throwable? = null
    val latch = java.util.concurrent.CountDownLatch(1)
    mainHandler.post {
      try {
        block()
      } catch (t: Throwable) {
        thrown = t
      } finally {
        latch.countDown()
      }
    }
    latch.await(2, TimeUnit.SECONDS)
    thrown?.let { throw it }
  }

  private fun runOnMainSyncBool(block: () -> Boolean): Boolean {
    if (Looper.myLooper() == Looper.getMainLooper()) return block()
    var result = false
    var thrown: Throwable? = null
    val latch = java.util.concurrent.CountDownLatch(1)
    mainHandler.post {
      try {
        result = block()
      } catch (t: Throwable) {
        thrown = t
      } finally {
        latch.countDown()
      }
    }
    latch.await(2, TimeUnit.SECONDS)
    thrown?.let { throw it }
    return result
  }

  private fun deckFor(deck: String): ExoPlayer? = if (deck == "B") playerB else playerA

  private fun initDecks() {
    mainHandler.post {
      val ctx = appContext.reactContext ?: return@post
      val am = ctx.getSystemService(Context.AUDIO_SERVICE) as AudioManager
      if (sessionId == 0) sessionId = am.generateAudioSessionId()
      if (playerA == null) playerA = buildDeckPlayer("A")
      if (playerB == null) playerB = buildDeckPlayer("B")
    }
  }

  private fun initSingleDeck(deck: String): ExoPlayer {
    val p = buildDeckPlayer(deck)
    if (deck == "B") playerB = p else playerA = p
    return p
  }

  private fun buildDeckPlayer(deck: String): ExoPlayer {
    val ctx = appContext.reactContext!!
    val am = ctx.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    if (sessionId == 0) sessionId = am.generateAudioSessionId()

    val fftProcessor = TeeAudioProcessor(GaanFftSink { bins ->
      mainHandler.post {
        sendEvent("onFftBins", mapOf("bins" to bins))
      }
    })

    val renderersFactory = object : DefaultRenderersFactory(ctx) {
      override fun buildAudioSink(
        context: Context,
        enableFloatOutput: Boolean,
        enableAudioTrackPlaybackParams: Boolean
      ): AudioSink {
        return DefaultAudioSink.Builder(context)
          .setAudioProcessors(arrayOf(fftProcessor))
          .build()
      }
    }

    val httpFactory = OkHttpDataSource.Factory { req ->
      val hdrs = deckHeaders[deck].orEmpty()
      val builder = req.newBuilder()
      for ((k, v) in hdrs) builder.header(k, v)
      okHttp.newCall(builder.build())
    }
    val dataSourceFactory = DefaultDataSource.Factory(ctx, httpFactory)

    val player = ExoPlayer.Builder(ctx, renderersFactory)
      .setMediaSourceFactory(DefaultMediaSourceFactory(dataSourceFactory))
      .build()

    val attrs = AudioAttributes.Builder()
      .setUsage(C.USAGE_MEDIA)
      .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
      .build()
    player.setAudioAttributes(attrs, true)
    player.setHandleAudioBecomingNoisy(true)
    player.audioSessionId = sessionId

    player.addListener(object : Player.Listener {
      override fun onPlaybackStateChanged(playbackState: Int) {
        if (playbackState == Player.STATE_ENDED) {
          sendEvent("onEnded", mapOf("deck" to deck))
        } else if (playbackState == Player.STATE_READY) {
          emitDeckProgress(deck, player)
          if (player.isPlaying) startProgressLoop()
        }
      }

      override fun onIsPlayingChanged(isPlaying: Boolean) {
        if (isPlaying) {
          emitDeckProgress(deck, player)
          startProgressLoop()
        }
      }

      override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
        if (!playWhenReady && (
            reason == Player.PLAY_WHEN_READY_CHANGE_REASON_AUDIO_FOCUS_LOSS ||
            reason == Player.PLAY_WHEN_READY_CHANGE_REASON_AUDIO_BECOMING_NOISY
          )
        ) {
          sendEvent("onRemoteAction", mapOf("action" to "pause"))
        }
      }

      override fun onPlayerError(error: PlaybackException) {
        sendEvent("onError", mapOf("deck" to deck, "message" to (error.message ?: "Playback error")))
      }
    })

    return player
  }

  private fun emitDeckProgress(deck: String, player: ExoPlayer) {
    val pos = (player.currentPosition.coerceAtLeast(0L)) / 1000.0
    val dur = if (player.duration != C.TIME_UNSET) player.duration / 1000.0 else 0.0
    sendEvent(
      "onProgress",
      mapOf("deck" to deck, "position" to pos, "duration" to dur, "playing" to player.isPlaying)
    )
  }

  private fun requirePlaybackLease() {
    if (!playbackLeaseRequired) return
    if (playbackLeaseAccount == null || playbackLeaseInstance == null ||
      playbackLeaseDeadlineElapsed <= SystemClock.elapsedRealtime()) {
      expirePlaybackLease()
      throw IllegalStateException("PLAYBACK_LEASE_EXPIRED")
    }
  }

  private fun armLeaseWatchdog() {
    leaseWatchdog?.let { mainHandler.removeCallbacks(it) }
    val deadline = playbackLeaseDeadlineElapsed
    val task = Runnable {
      if (playbackLeaseRequired && playbackLeaseDeadlineElapsed == deadline && deadline <= SystemClock.elapsedRealtime()) {
        expirePlaybackLease()
      }
    }
    leaseWatchdog = task
    mainHandler.postDelayed(task, (deadline - SystemClock.elapsedRealtime()).coerceAtLeast(1L))
  }

  private fun clearPlaybackLeaseState(stopAudio: Boolean, emitExpiry: Boolean) {
    leaseWatchdog?.let { mainHandler.removeCallbacks(it) }
    leaseWatchdog = null
    playbackLeaseAccount = null
    playbackLeaseInstance = null
    playbackLeaseDeadlineElapsed = 0L
    GaanMediaBus.playbackLeaseDeadlineElapsed = 0L
    GaanMediaBus.service?.clearPlaybackLeaseExpiry()
    if (stopAudio) {
      val stopPlayers = Runnable {
        try {
          playerA?.stop()
          playerA?.clearMediaItems()
        } catch (_: Throwable) {}
        try {
          playerB?.stop()
          playerB?.clearMediaItems()
        } catch (_: Throwable) {}
        GaanMediaBus.playing = false
        try {
          GaanMediaBus.service?.refreshNotification()
        } catch (_: Throwable) {}
      }
      // ExoPlayer must only be touched on the Android main thread (e.g. OnDestroy during Metro reload runs on a worker thread).
      if (Looper.myLooper() == Looper.getMainLooper()) {
        stopPlayers.run()
      } else {
        mainHandler.post(stopPlayers)
      }
    }
    if (emitExpiry) {
      try {
        sendEvent("onLeaseExpired", mapOf("ownerEpoch" to playbackLeaseEpoch))
      } catch (_: Throwable) {}
    }
  }

  private fun expirePlaybackLease() {
    clearPlaybackLeaseState(stopAudio = true, emitExpiry = true)
  }

  private fun startProgressLoop() {
    if (progressRunnable != null) return
    val r = object : Runnable {
      override fun run() {
        var anyPlaying = false
        playerA?.let { if (it.isPlaying) { emitDeckProgress("A", it); anyPlaying = true } }
        playerB?.let { if (it.isPlaying) { emitDeckProgress("B", it); anyPlaying = true } }
        if (anyPlaying) {
          mainHandler.postDelayed(this, 125L)
        } else {
          progressRunnable = null
        }
      }
    }
    progressRunnable = r
    mainHandler.postDelayed(r, 125L)
  }

  private fun releaseDecks() {
    mainHandler.post {
      try { dynamics?.release() } catch (_: Throwable) {}
      dynamics = null
      try { fallbackEq?.release() } catch (_: Throwable) {}
      fallbackEq = null
      try { playerA?.release() } catch (_: Throwable) {}
      playerA = null
      try { playerB?.release() } catch (_: Throwable) {}
      playerB = null
    }
  }

  private fun applyNativeEq(enabled: Boolean, gains: List<Double>, autoHeadroom: Boolean) {
    if (sessionId == 0) return
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      try {
        if (dynamics == null) {
          val cfg = DynamicsProcessing.Config.Builder(
            DynamicsProcessing.VARIANT_FAVOR_FREQUENCY_RESOLUTION,
            2,
            true,
            10,
            false,
            0,
            false,
            0,
            true
          ).build()
          dynamics = DynamicsProcessing(0, sessionId, cfg)
        }
        val dp = dynamics!!
        dp.enabled = enabled
        val peakDb = if (enabled && autoHeadroom) gains.filter { it > 0.0 }.maxOrNull() ?: 0.0 else 0.0
        val preGainDb = if (peakDb > 0.0) -(peakDb * 0.65).toFloat() else 0.0f
        for (ch in 0 until 2) {
          dp.setInputGainbyChannel(ch, preGainDb)
          val eq = dp.getPreEqByChannelIndex(ch)
          eq.isEnabled = enabled
          for (b in 0 until 10) {
            val band = eq.getBand(b)
            band.isEnabled = enabled
            band.cutoffFrequency = eqCutoffs[b]
            band.gain = if (enabled) (gains.getOrNull(b) ?: 0.0).toFloat().coerceIn(-12f, 12f) else 0f
          }
          dp.setPreEqByChannelIndex(ch, eq)
          val limiter = dp.getLimiterByChannelIndex(ch)
          limiter.isEnabled = enabled
          limiter.threshold = -0.5f
          limiter.ratio = 20.0f
          limiter.attackTime = 2.0f
          limiter.releaseTime = 150.0f
          dp.setLimiterByChannelIndex(ch, limiter)
        }
        return
      } catch (_: Throwable) {
        try { dynamics?.release() } catch (_: Throwable) {}
        dynamics = null
      }
    }

    try {
      if (fallbackEq == null) fallbackEq = Equalizer(0, sessionId)
      val eq = fallbackEq!!
      eq.enabled = enabled
      val bands = eq.numberOfBands.toInt()
      val range = eq.bandLevelRange
      for (b in 0 until bands) {
        val centerHz = eq.getCenterFreq(b.toShort()) / 1000f
        val nearestIdx = eqCenters.indices.minByOrNull { kotlin.math.abs(eqCenters[it] - centerHz) } ?: 0
        val db = if (enabled) (gains.getOrNull(nearestIdx) ?: 0.0).toFloat().coerceIn(-12f, 12f) else 0f
        val levelMb = (db * 100f).toInt().coerceIn(range[0].toInt(), range[1].toInt()).toShort()
        eq.setBandLevel(b.toShort(), levelMb)
      }
    } catch (_: Throwable) {}
  }

  private fun listOutputs(): List<Map<String, Any>> {
    val ctx = appContext.reactContext ?: return emptyList()
    val am = ctx.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    val devices = am.getDevices(AudioManager.GET_DEVICES_OUTPUTS)
    val result = mutableListOf<Map<String, Any>>()
    val seen = HashSet<String>()
    for (d in devices) {
      val typeStr = when (d.type) {
        AudioDeviceInfo.TYPE_BLUETOOTH_A2DP, AudioDeviceInfo.TYPE_BLUETOOTH_SCO, AudioDeviceInfo.TYPE_BLE_HEADSET, AudioDeviceInfo.TYPE_BLE_SPEAKER -> "bluetooth"
        AudioDeviceInfo.TYPE_WIRED_HEADSET, AudioDeviceInfo.TYPE_WIRED_HEADPHONES, AudioDeviceInfo.TYPE_USB_HEADSET -> "wired"
        AudioDeviceInfo.TYPE_BUILTIN_SPEAKER, AudioDeviceInfo.TYPE_BUILTIN_EARPIECE -> "speaker"
        else -> "other"
      }
      val id = d.id.toString()
      val name = (d.productName?.toString()?.takeIf { it.isNotBlank() } ?: when (typeStr) {
        "bluetooth" -> "Bluetooth Audio"
        "wired" -> "Wired Headphones"
        "speaker" -> "Phone Speaker"
        else -> "Audio Output"
      })
      val key = "$name|$typeStr"
      if (!seen.add(key)) continue
      result.add(
        mapOf(
          "id" to id,
          "name" to name,
          "type" to typeStr,
          "active" to (selectedDeviceId == id || (selectedDeviceId.isEmpty() && typeStr != "other"))
        )
      )
    }
    if (result.isEmpty()) {
      result.add(mapOf("id" to "default", "name" to "Phone Speaker", "type" to "speaker", "active" to true))
    }
    return result
  }

  private fun registerDeviceWatch() {
    val ctx = appContext.reactContext ?: return
    val am = ctx.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    val cb = object : AudioDeviceCallback() {
      override fun onAudioDevicesAdded(addedDevices: Array<out AudioDeviceInfo>?) {
        sendEvent("onDeviceChange", emptyMap<String, Any>())
      }

      override fun onAudioDevicesRemoved(removedDevices: Array<out AudioDeviceInfo>?) {
        sendEvent("onDeviceChange", emptyMap<String, Any>())
      }
    }
    deviceCallback = cb
    am.registerAudioDeviceCallback(cb, mainHandler)
  }

  private fun unregisterDeviceWatch() {
    val ctx = appContext.reactContext ?: return
    val cb = deviceCallback ?: return
    val am = ctx.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    am.unregisterAudioDeviceCallback(cb)
    deviceCallback = null
  }

  private fun extractMetadataNative(uri: String): Map<String, Any?>? {
    val ctx = appContext.reactContext ?: return null
    val mmr = MediaMetadataRetriever()
    return try {
      val parsed = Uri.parse(uri)
      when (parsed.scheme) {
        "content" -> mmr.setDataSource(ctx, parsed)
        "file" -> mmr.setDataSource(parsed.path ?: uri)
        else -> mmr.setDataSource(uri)
      }
      val title = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_TITLE)
      val artist = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ARTIST)
        ?: mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ALBUMARTIST)
      val album = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ALBUM)
      val genre = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_GENRE)
      val durMs = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toDoubleOrNull() ?: 0.0
      val mime = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_MIMETYPE)
      val art = mmr.embeddedPicture
      val artB64 = art?.let { Base64.encodeToString(it, Base64.NO_WRAP) }
      val ext = if (art != null && art.size >= 2 && art[0] == 0x89.toByte() && art[1] == 0x50.toByte()) "png" else "jpg"

      mapOf(
        "title" to title,
        "artist" to artist,
        "album" to album,
        "genre" to genre,
        "duration" to (durMs / 1000.0),
        "codec" to mime,
        "artworkBase64" to artB64,
        "artworkExt" to if (artB64 != null) ext else null
      )
    } catch (_: Throwable) {
      null
    } finally {
      try { mmr.release() } catch (_: Throwable) {}
    }
  }

  private fun sampleImageRgbaNative(uri: String, size: Int): String? {
    val ctx = appContext.reactContext ?: return null
    val bmp: Bitmap = try {
      when {
        uri.startsWith("http://") || uri.startsWith("https://") -> {
          val req = Request.Builder().url(uri).build()
          okHttp.newCall(req).execute().use { res ->
            val bytes = res.body?.bytes() ?: return null
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
          }
        }
        uri.startsWith("content://") -> {
          ctx.contentResolver.openInputStream(Uri.parse(uri))?.use { BitmapFactory.decodeStream(it) }
        }
        uri.startsWith("file://") -> {
          BitmapFactory.decodeFile(URL(uri).path)
        }
        else -> BitmapFactory.decodeFile(uri)
      }
    } catch (_: Throwable) {
      null
    } ?: return null

    val scaled = Bitmap.createScaledBitmap(bmp, size, size, true)
    if (scaled !== bmp) bmp.recycle()
    val pixels = IntArray(size * size)
    scaled.getPixels(pixels, 0, size, 0, 0, size, size)
    scaled.recycle()

    val rgba = ByteArray(size * size * 4)
    for (i in pixels.indices) {
      val p = pixels[i]
      val off = i * 4
      rgba[off] = ((p shr 16) and 0xFF).toByte()
      rgba[off + 1] = ((p shr 8) and 0xFF).toByte()
      rgba[off + 2] = (p and 0xFF).toByte()
      rgba[off + 3] = ((p ushr 24) and 0xFF).toByte()
    }
    return Base64.encodeToString(rgba, Base64.NO_WRAP)
  }
}

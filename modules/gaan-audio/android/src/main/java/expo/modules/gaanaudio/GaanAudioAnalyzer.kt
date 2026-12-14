package expo.modules.gaanaudio

import android.content.Context
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.net.Uri
import android.os.SystemClock
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.audio.TeeAudioProcessor
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.*

/** Real-time 32-band logarithmic spectrum FFT sink over ExoPlayer PCM frames. */
@OptIn(UnstableApi::class)
internal class GaanFftSink(
  private val emitBins: (List<Double>) -> Unit
) : TeeAudioProcessor.AudioBufferSink {
  private val nFft = 256
  private var sampleRate = 44100
  private var channelCount = 2
  private var encoding = C.ENCODING_PCM_16BIT
  private var lastEmitMs = 0L
  private val real = DoubleArray(nFft)
  private val imag = DoubleArray(nFft)
  private val smoothed = DoubleArray(32)
  private val hann = DoubleArray(nFft) { i -> 0.5 * (1.0 - cos(2.0 * PI * i / (nFft - 1))) }

  override fun flush(sampleRateHz: Int, channelCount: Int, encoding: Int) {
    this.sampleRate = sampleRateHz.coerceAtLeast(8000)
    this.channelCount = channelCount.coerceAtLeast(1)
    this.encoding = encoding
  }

  override fun handleBuffer(buffer: ByteBuffer) {
    val now = SystemClock.elapsedRealtime()
    if (now - lastEmitMs < 45L) return
    val dup = buffer.slice().order(ByteOrder.LITTLE_ENDIAN)
    val avail = dup.remaining()
    if (avail < nFft * 2 * channelCount) return
    lastEmitMs = now

    if (encoding == C.ENCODING_PCM_FLOAT) {
      val step = channelCount
      for (i in 0 until nFft) {
        var sum = 0.0
        for (c in 0 until step) {
          if (dup.remaining() >= 4) sum += dup.float.toDouble()
        }
        real[i] = (sum / step) * hann[i]
        imag[i] = 0.0
      }
    } else {
      val step = channelCount
      for (i in 0 until nFft) {
        var sum = 0.0
        for (c in 0 until step) {
          if (dup.remaining() >= 2) sum += dup.short.toDouble() / 32768.0
        }
        real[i] = (sum / step) * hann[i]
        imag[i] = 0.0
      }
    }

    fftInPlace(real, imag)

    val half = nFft / 2
    val bins = ArrayList<Double>(32)
    val fMin = 30.0
    val fMax = min(16000.0, sampleRate / 2.0)
    val ratio = fMax / fMin
    for (b in 0 until 32) {
      val loHz = fMin * ratio.pow(b / 32.0)
      val hiHz = fMin * ratio.pow((b + 1) / 32.0)
      val loBin = max(1, floor(loHz * nFft / sampleRate).toInt())
      val hiBin = min(half - 1, max(loBin, ceil(hiHz * nFft / sampleRate).toInt()))
      var peak = 0.0
      for (k in loBin..hiBin) {
        val mag = hypot(real[k], imag[k]) / (nFft / 2.0)
        if (mag > peak) peak = mag
      }
      val db = 20.0 * log10(max(1e-5, peak))
      val norm = ((db + 56.0) / 52.0).coerceIn(0.0, 1.0)
      smoothed[b] = max(norm, smoothed[b] * 0.72)
      bins.add(smoothed[b])
    }
    emitBins(bins)
  }

  private fun fftInPlace(re: DoubleArray, im: DoubleArray) {
    val n = re.size
    var j = 0
    for (i in 1 until n) {
      var bit = n shr 1
      while (j and bit != 0) {
        j = j xor bit
        bit = bit shr 1
      }
      j = j xor bit
      if (i < j) {
        val tr = re[i]; re[i] = re[j]; re[j] = tr
        val ti = im[i]; im[i] = im[j]; im[j] = ti
      }
    }
    var len = 2
    while (len <= n) {
      val ang = -2.0 * PI / len
      val wlenR = cos(ang)
      val wlenI = sin(ang)
      var i = 0
      while (i < n) {
        var wr = 1.0
        var wi = 0.0
        val half = len / 2
        for (k in 0 until half) {
          val ur = re[i + k]
          val ui = im[i + k]
          val vr = re[i + k + half] * wr - im[i + k + half] * wi
          val vi = re[i + k + half] * wi + im[i + k + half] * wr
          re[i + k] = ur + vr
          im[i + k] = ui + vi
          re[i + k + half] = ur - vr
          im[i + k + half] = ui - vi
          val nextWr = wr * wlenR - wi * wlenI
          wi = wr * wlenI + wi * wlenR
          wr = nextWr
        }
        i += len
      }
      len = len shl 1
    }
  }
}

/**
 * Decodes audio via MediaExtractor + MediaCodec into mono downsampled PCM (~22.05kHz) and
 * computes BS.1770 integrated LUFS, leading/trailing silence edges (-42 dBFS), music onset,
 * and intro/outro beat grids matching SOURCE analysis.ts.
 */
internal object GaanAudioAnalyzer {
  fun analyzeUri(
    context: Context,
    uriStr: String,
    headers: Map<String, String>,
    durationHintSec: Double
  ): Map<String, Any?>? {
    if (durationHintSec > 20 * 60) return null
    val parsed = Uri.parse(uriStr)
    val scheme = parsed.scheme?.lowercase()
    if (scheme == "http" || scheme == "https") return null
    val extractor = MediaExtractor()
    var codec: MediaCodec? = null
    try {
      if (parsed.scheme == "content") {
        extractor.setDataSource(context, parsed, null)
      } else if (parsed.scheme == "file") {
        extractor.setDataSource(parsed.path ?: uriStr)
      } else if (uriStr.startsWith("/")) {
        extractor.setDataSource(uriStr)
      } else {
        extractor.setDataSource(uriStr, headers)
      }

      var trackIndex = -1
      var format: MediaFormat? = null
      for (i in 0 until extractor.trackCount) {
        val f = extractor.getTrackFormat(i)
        val mime = f.getString(MediaFormat.KEY_MIME) ?: ""
        if (mime.startsWith("audio/")) {
          trackIndex = i
          format = f
          break
        }
      }
      if (trackIndex < 0 || format == null) return null
      extractor.selectTrack(trackIndex)

      val mime = format.getString(MediaFormat.KEY_MIME)!!
      val srcSr = format.getInteger(MediaFormat.KEY_SAMPLE_RATE).coerceAtLeast(8000)
      val srcCh = format.getInteger(MediaFormat.KEY_CHANNEL_COUNT).coerceAtLeast(1)
      val targetSr = if (durationHintSec > 600) 11025 else 22050
      val decimate = max(1, (srcSr.toDouble() / targetSr).roundToInt())
      val effectiveSr = srcSr.toDouble() / decimate

      codec = MediaCodec.createDecoderByType(mime)
      codec.configure(format, null, null, 0)
      codec.start()

      val chunkSize = 16384
      val chunks = ArrayList<FloatArray>(32)
      var curChunk = FloatArray(chunkSize)
      var curLen = 0
      var totalSamples = 0
      val maxSamples = (20 * 60 * effectiveSr).toInt()
      val info = MediaCodec.BufferInfo()
      var inputDone = false
      var outputDone = false
      var phaseCounter = 0

      while (!outputDone && totalSamples < maxSamples) {
        if (!inputDone) {
          val inIdx = codec.dequeueInputBuffer(5000)
          if (inIdx >= 0) {
            val buf = codec.getInputBuffer(inIdx)!!
            val sampleSize = extractor.readSampleData(buf, 0)
            if (sampleSize < 0) {
              codec.queueInputBuffer(inIdx, 0, 0, 0L, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
              inputDone = true
            } else {
              codec.queueInputBuffer(inIdx, 0, sampleSize, extractor.sampleTime, 0)
              extractor.advance()
            }
          }
        }

        val outIdx = codec.dequeueOutputBuffer(info, 5000)
        if (outIdx >= 0) {
          val outBuf = codec.getOutputBuffer(outIdx)
          if (outBuf != null && info.size > 0) {
            outBuf.position(info.offset)
            outBuf.limit(info.offset + info.size)
            val sBuf = outBuf.order(ByteOrder.LITTLE_ENDIAN).asShortBuffer()
            while (sBuf.remaining() >= srcCh && totalSamples < maxSamples) {
              var acc = 0f
              for (c in 0 until srcCh) acc += sBuf.get() / 32768f
              val mono = acc / srcCh
              if (phaseCounter++ % decimate == 0) {
                if (curLen == chunkSize) {
                  chunks.add(curChunk)
                  curChunk = FloatArray(chunkSize)
                  curLen = 0
                }
                curChunk[curLen++] = mono
                totalSamples++
              }
            }
          }
          codec.releaseOutputBuffer(outIdx, false)
          if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) outputDone = true
        }
      }

      if (totalSamples == 0) return null
      val pcm = FloatArray(totalSamples)
      var offset = 0
      for (chunk in chunks) {
        System.arraycopy(chunk, 0, pcm, offset, chunk.size)
        offset += chunk.size
      }
      if (curLen > 0) System.arraycopy(curChunk, 0, pcm, offset, curLen)
      return analysePcm(pcm, effectiveSr)
    } catch (_: Throwable) {
      return null
    } finally {
      try { codec?.stop() } catch (_: Throwable) {}
      try { codec?.release() } catch (_: Throwable) {}
      try { extractor.release() } catch (_: Throwable) {}
    }
  }

  private fun analysePcm(pcm: FloatArray, sr: Double): Map<String, Any?> {
    val n = pcm.size
    val shelf = highShelfCoefs(1681.974450955533, 3.999843853973347, 0.7071752369554196, sr)
    val hp = highPassCoefs(38.13547087602444, 0.5003270373238773, sr)
    val sub = max(1, (sr / 10.0).toInt())
    val energy = DoubleArray(n / sub)

    var first = n
    var last = -1
    var x1 = 0.0; var x2 = 0.0; var y1 = 0.0; var y2 = 0.0; var z1 = 0.0; var z2 = 0.0
    var acc = 0.0; var k = 0; var j = 0; var dn = 1e-20
    val b0 = shelf[0]; val b1 = shelf[1]; val b2 = shelf[2]; val a1 = shelf[3]; val a2 = shelf[4]
    val c0 = hp[0]; val c1 = hp[1]; val c2 = hp[2]; val d1 = hp[3]; val d2 = hp[4]

    for (i in 0 until n) {
      val s = pcm[i].toDouble()
      if (s > 0.008 || s < -0.008) {
        if (i < first) first = i
        if (i > last) last = i
      }
      dn = -dn
      val x0 = s + dn
      val y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
      val z0 = c0 * y0 + c1 * y1 + c2 * y2 - d1 * z1 - d2 * z2
      x2 = x1; x1 = x0; y2 = y1; y1 = y0; z2 = z1; z1 = z0
      acc += z0 * z0
      if (++k == sub) {
        if (j < energy.size) energy[j++] = acc
        acc = 0.0
        k = 0
      }
    }

    val margin = max(1, (sr * 0.04).toInt())
    val headAt = if (last < 0) 0 else max(0, first - margin)
    val endAt = if (last < 0) n else min(n, last + margin + 1)

    fun gatedMean(floor: Double): Double {
      var sum = 0.0
      var count = 0
      var b = 0
      while (b + 4 <= energy.size) {
        val z = (energy[b] + energy[b + 1] + energy[b + 2] + energy[b + 3]) / (4.0 * sub)
        if (z > floor) {
          sum += z
          count++
        }
        b++
      }
      return if (count > 0) sum / count else 0.0
    }

    val absGate = 10.0.pow((-70.0 + 0.691) / 10.0)
    val absMean = if (sr >= 8000 && n >= sr) gatedMean(absGate) else 0.0
    val relMean = if (absMean > 0.0) gatedMean(max(absGate, absMean / 10.0)) else 0.0
    val lufs: Double? = if (relMean > 0.0) -0.691 + 10.0 * log10(relMean) else null

    val span = (15.0 * sr).roundToInt()
    val onset = musicOnset(pcm, sr)
    val intro = beatGrid(pcm, sr, headAt, min(endAt, headAt + span), headAt, true)
    val outro = beatGrid(pcm, sr, max(headAt, endAt - span), endAt, endAt, false)

    return mapOf(
      "head" to headAt / sr,
      "tail" to (n - endAt) / sr,
      "lufs" to lufs,
      "onset" to onset,
      "intro" to intro,
      "outro" to outro
    )
  }

  private fun highShelfCoefs(f0: Double, dbGain: Double, q: Double, fs: Double): DoubleArray {
    val k = tan(PI * f0 / fs)
    val vh = 10.0.pow(dbGain / 20.0)
    val vb = vh.pow(0.4996667741545416)
    val a0 = 1.0 + k / q + k * k
    return doubleArrayOf(
      (vh + (vb * k) / q + k * k) / a0,
      (2.0 * (k * k - vh)) / a0,
      (vh - (vb * k) / q + k * k) / a0,
      (2.0 * (k * k - 1.0)) / a0,
      (1.0 - k / q + k * k) / a0
    )
  }

  private fun highPassCoefs(f0: Double, q: Double, fs: Double): DoubleArray {
    val k = tan(PI * f0 / fs)
    val a0 = 1.0 + k / q + k * k
    return doubleArrayOf(1.0, -2.0, 1.0, (2.0 * (k * k - 1.0)) / a0, (1.0 - k / q + k * k) / a0)
  }

  private fun musicOnset(pcm: FloatArray, sr: Double): Double? {
    val win = (sr * 0.5).toInt().coerceAtLeast(1)
    val total = min(pcm.size, (sr * 75.0).toInt())
    val windows = total / win
    if (windows < 8) return null
    var run = 0
    for (w in 0 until windows) {
      var sum = 0.0
      val base = w * win
      var i = 0
      while (i < win) {
        val v = pcm[base + i].toDouble()
        sum += v * v
        i += 2
      }
      val rms = sqrt((sum * 2.0) / win)
      if (rms > 0.055) {
        if (++run >= 4) return max(0, (w - 3) * win) / sr
      } else {
        run = 0
      }
    }
    return null
  }

  private fun beatGrid(
    pcm: FloatArray,
    sr: Double,
    lo: Int,
    hi: Int,
    anchor: Int,
    first: Boolean
  ): Map<String, Any>? {
    val hop = (sr / 86.0).roundToInt().coerceAtLeast(1)
    val from = max(0, lo - 4 * hop)
    val to = min(pcm.size, hi + 4 * hop)
    val win = hop * 2
    val frames = (to - from - win) / hop
    if (frames < 64) return null

    val env = DoubleArray(frames - 1)
    var prev = 0.0
    var hasEnergy = false
    for (f in 0 until frames) {
      var sum = 0.0
      val base = from + f * hop
      for (i in base until base + win) {
        val v = pcm[i].toDouble()
        sum += v * v
      }
      val e = sqrt(sum / win)
      if (f > 0) {
        val d = max(0.0, e - prev)
        env[f - 1] = d
        if (d > 0.0) hasEnergy = true
      }
      prev = e
    }
    if (!hasEnergy) return null

    val fps = sr / hop
    var mean = 0.0
    for (v in env) mean += v
    mean /= max(1, env.size)
    val onset = DoubleArray(env.size) { env[it] - mean }
    var sumSq = 0.0
    for (v in onset) sumSq += v * v
    if (sumSq <= 0.0) return null

    val minLag = floor((60.0 / 220.0) * fps).toInt().coerceAtLeast(1)
    val maxLag = ceil((60.0 / 50.0) * fps).toInt()
    var bestLag = 0
    var bestVal = 0.0
    for (lag in minLag..min(maxLag, onset.size - 1)) {
      var dot = 0.0
      for (f in 0 until onset.size - lag) dot += onset[f] * onset[f + lag]
      val norm = (dot / sumSq) * onset.size
      var bpm = (60.0 * fps) / lag
      while (bpm < 85.0) bpm *= 2.0
      while (bpm > 180.0) bpm /= 2.0
      val weight = if (bpm in 85.0..180.0) 1.0 else 0.55
      val valScore = norm * weight
      if (valScore > bestVal) {
        bestVal = valScore
        bestLag = lag
      }
    }
    if (bestLag == 0 || min(1.0, max(0.0, bestVal)) < 0.08) return null
    var coarseBpm = (60.0 * fps) / bestLag
    while (coarseBpm < 85.0) coarseBpm *= 2.0
    while (coarseBpm > 180.0) coarseBpm /= 2.0

    val p0 = (60.0 * fps) / coarseBpm
    var best = -1.0
    var period = p0
    var phase = 0.0
    for (step in -30..30) {
      val p = p0 * (1.0 + step / 1000.0)
      var ph = 0.0
      while (ph < p) {
        var sum = 0.0
        var count = 0
        var x = ph
        while (x < env.size - 0.5) {
          sum += env[x.roundToInt().coerceIn(0, env.size - 1)]
          count++
          x += p
        }
        if (count > 0 && sum / count > best) {
          best = sum / count
          period = p
          phase = ph
        }
        ph += 1.0
      }
    }
    val a = (anchor - from).toDouble() / hop - 2.5
    val beat = phase + (if (first) ceil((a - 0.5 - phase) / period) else ceil((a - phase) / period) - 1.0) * period
    var at = beat
    var peak = 0.0
    for (f in max(0, beat.roundToInt() - 2)..min(env.size - 1, beat.roundToInt() + 2)) {
      if (env[f] > peak) {
        peak = env[f]
        at = f.toDouble()
      }
    }
    return mapOf(
      "bpm" to (60.0 * fps) / period,
      "at" to max(0.0, (from + (at + 2.5) * hop) / sr)
    )
  }
}

import Accelerate
import AVFoundation
import AudioToolbox
import Foundation
import MediaToolbox

internal struct BiquadCoefs {
  var b0: Float = 1
  var b1: Float = 0
  var b2: Float = 0
  var a1: Float = 0
  var a2: Float = 0
}

internal struct BiquadState {
  var x1: Float = 0
  var x2: Float = 0
  var y1: Float = 0
  var y2: Float = 0
}

/** Real-time 10-band biquad EQ + auto headroom + -0.5 dBFS soft limiter + 32-band vDSP FFT for AVPlayer MTAudioProcessingTap. */
internal final class GaanEqTapContext {
  let lock = NSLock()
  var enabled: Bool = false
  var gainsDb: [Float] = [Float](repeating: 0, count: 10)
  var autoHeadroom: Bool = true
  var sampleRate: Float = 44100
  var coefs: [BiquadCoefs] = [BiquadCoefs](repeating: BiquadCoefs(), count: 10)
  var statesL: [BiquadState] = [BiquadState](repeating: BiquadState(), count: 10)
  var statesR: [BiquadState] = [BiquadState](repeating: BiquadState(), count: 10)
  var preGain: Float = 1.0

  private let bandCenters: [Float] = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]
  private var smoothedBins: [Double] = [Double](repeating: 0, count: 32)
  private var lastFftTime: TimeInterval = 0
  private let nFft = 256
  private var fftSetup: vDSP_DFT_Setup?
  private var hannWindow: [Float]
  var onFftBins: (([Double]) -> Void)?

  init() {
    hannWindow = [Float](repeating: 0, count: 256)
    vDSP_hann_window(&hannWindow, vDSP_Length(nFft), Int32(vDSP_HANN_NORM))
    fftSetup = vDSP_DFT_zop_CreateSetup(nil, vDSP_Length(nFft), vDSP_DFT_Direction.FORWARD)
    recomputeLocked()
  }

  deinit {
    if let setup = fftSetup {
      vDSP_DFT_DestroySetup(setup)
    }
  }

  func update(enabled: Bool, gains: [Double], autoHeadroom: Bool) {
    lock.lock()
    self.enabled = enabled
    self.autoHeadroom = autoHeadroom
    for i in 0..<10 {
      self.gainsDb[i] = Float(min(12.0, max(-12.0, i < gains.count ? gains[i] : 0.0)))
    }
    recomputeLocked()
    lock.unlock()
  }

  func setSampleRate(_ sr: Float) {
    lock.lock()
    if abs(self.sampleRate - sr) > 1 {
      self.sampleRate = max(8000, sr)
      recomputeLocked()
    }
    lock.unlock()
  }

  private func recomputeLocked() {
    let fs = sampleRate
    let q: Float = 1.41
    for i in 0..<10 {
      let db = enabled ? gainsDb[i] : 0
      if abs(db) < 0.01 {
        coefs[i] = BiquadCoefs()
        continue
      }
      let f0 = min(bandCenters[i], fs * 0.45)
      let w0 = 2.0 * Float.pi * f0 / fs
      let A = powf(10.0, db / 40.0)
      let alpha = sinf(w0) / (2.0 * q)
      let cosW = cosf(w0)
      if i == 0 {
        let twoSqrtAAlpha = 2.0 * sqrtf(A) * alpha
        let a0 = (A + 1) + (A - 1) * cosW + twoSqrtAAlpha
        coefs[i] = BiquadCoefs(
          b0: (A * ((A + 1) - (A - 1) * cosW + twoSqrtAAlpha)) / a0,
          b1: (2 * A * ((A - 1) - (A + 1) * cosW)) / a0,
          b2: (A * ((A + 1) - (A - 1) * cosW - twoSqrtAAlpha)) / a0,
          a1: (-2 * ((A - 1) + (A + 1) * cosW)) / a0,
          a2: ((A + 1) + (A - 1) * cosW - twoSqrtAAlpha) / a0
        )
      } else if i == 9 {
        let twoSqrtAAlpha = 2.0 * sqrtf(A) * alpha
        let a0 = (A + 1) - (A - 1) * cosW + twoSqrtAAlpha
        coefs[i] = BiquadCoefs(
          b0: (A * ((A + 1) + (A - 1) * cosW + twoSqrtAAlpha)) / a0,
          b1: (-2 * A * ((A - 1) + (A + 1) * cosW)) / a0,
          b2: (A * ((A + 1) + (A - 1) * cosW - twoSqrtAAlpha)) / a0,
          a1: (2 * ((A - 1) - (A + 1) * cosW)) / a0,
          a2: ((A + 1) - (A - 1) * cosW - twoSqrtAAlpha) / a0
        )
      } else {
        let a0 = 1.0 + alpha / A
        coefs[i] = BiquadCoefs(
          b0: (1.0 + alpha * A) / a0,
          b1: (-2.0 * cosW) / a0,
          b2: (1.0 - alpha * A) / a0,
          a1: (-2.0 * cosW) / a0,
          a2: (1.0 - alpha / A) / a0
        )
      }
    }
    let peakBoost = enabled && autoHeadroom ? max(0, gainsDb.max() ?? 0) : 0
    preGain = peakBoost > 0 ? powf(10.0, -(peakBoost * 0.65) / 20.0) : 1.0
  }

  func process(bufferList: UnsafeMutablePointer<AudioBufferList>, frameCount: Int) {
    let abl = UnsafeMutableAudioBufferListPointer(bufferList)
    lock.lock()
    let eqOn = enabled
    let activeCoefs = coefs
    let gainScale = preGain
    let sr = sampleRate
    lock.unlock()

    let threshold: Float = powf(10.0, -0.5 / 20.0)
    var monoForFft: [Float]? = nil
    let now = ProcessInfo.processInfo.systemUptime
    let wantFft = (now - lastFftTime >= 0.045) && frameCount >= nFft && onFftBins != nil
    if wantFft {
      lastFftTime = now
      monoForFft = [Float](repeating: 0, count: nFft)
    }

    for (chIdx, buf) in abl.enumerated() {
      guard let raw = buf.mData else { continue }
      let ptr = raw.assumingMemoryBound(to: Float.self)
      if wantFft, chIdx == 0 {
        for i in 0..<nFft {
          monoForFft?[i] = ptr[i]
        }
      }
      if eqOn {
        var states = chIdx == 0 ? statesL : statesR
        for i in 0..<frameCount {
          var sample = ptr[i] * gainScale
          for b in 0..<10 {
            let c = activeCoefs[b]
            var st = states[b]
            let y = c.b0 * sample + c.b1 * st.x1 + c.b2 * st.x2 - c.a1 * st.y1 - c.a2 * st.y2
            st.x2 = st.x1; st.x1 = sample
            st.y2 = st.y1; st.y1 = y
            states[b] = st
            sample = y
          }
          // Soft brickwall ceiling at -0.5 dBFS
          let absS = abs(sample)
          if absS > threshold {
            let sign: Float = sample >= 0 ? 1 : -1
            sample = sign * (threshold + (absS - threshold) / (1.0 + 19.0 * (absS - threshold)))
            sample = min(threshold, max(-threshold, sample))
          }
          ptr[i] = sample
        }
        if chIdx == 0 { statesL = states } else { statesR = states }
      }
    }

    if let samples = monoForFft, let setup = fftSetup {
      emitSpectrum(samples: samples, sr: sr, setup: setup)
    }
  }

  private func emitSpectrum(samples: [Float], sr: Float, setup: vDSP_DFT_Setup) {
    var windowed = [Float](repeating: 0, count: nFft)
    vDSP_vmul(samples, 1, hannWindow, 1, &windowed, 1, vDSP_Length(nFft))
    var imagIn = [Float](repeating: 0, count: nFft)
    var realOut = [Float](repeating: 0, count: nFft)
    var imagOut = [Float](repeating: 0, count: nFft)
    vDSP_DFT_Execute(setup, &windowed, &imagIn, &realOut, &imagOut)

    let half = nFft / 2
    var bins = [Double](repeating: 0, count: 32)
    let fMin = 30.0
    let fMax = min(16000.0, Double(sr) / 2.0)
    let ratio = fMax / fMin
    for b in 0..<32 {
      let loHz = fMin * pow(ratio, Double(b) / 32.0)
      let hiHz = fMin * pow(ratio, Double(b + 1) / 32.0)
      let loBin = max(1, Int(floor(loHz * Double(nFft) / Double(sr))))
      let hiBin = min(half - 1, max(loBin, Int(ceil(hiHz * Double(nFft) / Double(sr)))))
      var peak = 0.0
      for k in loBin...hiBin {
        let mag = hypot(Double(realOut[k]), Double(imagOut[k])) / Double(nFft / 2)
        if mag > peak { peak = mag }
      }
      let db = 20.0 * log10(max(1e-5, peak))
      let norm = min(1.0, max(0.0, (db + 56.0) / 52.0))
      smoothedBins[b] = max(norm, smoothedBins[b] * 0.72)
      bins[b] = smoothedBins[b]
    }
    onFftBins?(bins)
  }
}

/** Offline AVAssetReader PCM track analyzer producing TrackAnalysis (edges, LUFS, onset, intro/outro beats). */
internal enum GaanAudioAnalyzer {
  static func analyze(url: URL, headers: [String: String], durationHintSec: Double) async -> [String: Any?]? {
    if durationHintSec > 20 * 60 { return nil }
    let options: [String: Any]? = headers.isEmpty ? nil : ["AVURLAssetHTTPHeaderFieldsKey": headers]
    let asset = AVURLAsset(url: url, options: options)
    do {
      guard let track = try await asset.loadTracks(withMediaType: .audio).first else { return nil }
      let reader = try AVAssetReader(asset: asset)
      let targetSr: Double = durationHintSec > 600 ? 11025 : 22050
      let outputSettings: [String: Any] = [
        AVFormatIDKey: kAudioFormatLinearPCM,
        AVLinearPCMBitDepthKey: 32,
        AVLinearPCMIsFloatKey: true,
        AVLinearPCMIsBigEndianKey: false,
        AVLinearPCMIsNonInterleaved: false,
        AVSampleRateKey: targetSr,
        AVNumberOfChannelsKey: 1,
      ]
      let output = AVAssetReaderTrackOutput(track: track, outputSettings: outputSettings)
      output.alwaysCopiesSampleData = false
      guard reader.canAdd(output) else { return nil }
      reader.add(output)
      guard reader.startReading() else { return nil }

      var pcm: [Float] = []
      let maxSamples = Int(20 * 60 * targetSr)
      pcm.reserveCapacity(min(maxSamples, 22050 * 240))

      while reader.status == .reading && pcm.count < maxSamples {
        guard let sampleBuffer = output.copyNextSampleBuffer() else { break }
        if let blockBuffer = CMSampleBufferGetDataBuffer(sampleBuffer) {
          let len = CMBlockBufferGetDataLength(blockBuffer)
          var ptr: UnsafeMutablePointer<Int8>? = nil
          if CMBlockBufferGetDataPointer(blockBuffer, atOffset: 0, lengthAtOffsetOut: nil, totalLengthOut: nil, dataPointerOut: &ptr) == noErr, let p = ptr {
            let count = len / MemoryLayout<Float>.stride
            let floats = UnsafeBufferPointer<Float>(start: UnsafeRawPointer(p).assumingMemoryBound(to: Float.self), count: count)
            pcm.append(contentsOf: floats)
          }
        }
        CMSampleBufferInvalidate(sampleBuffer)
      }

      guard !pcm.isEmpty else { return nil }
      return analysePcm(pcm, sr: targetSr)
    } catch {
      return nil
    }
  }

  private static func analysePcm(_ pcm: [Float], sr: Double) -> [String: Any?] {
    let n = pcm.count
    let shelf = highShelfCoefs(1681.974450955533, 3.999843853973347, 0.7071752369554196, sr)
    let hp = highPassCoefs(38.13547087602444, 0.5003270373238773, sr)
    let sub = max(1, Int(sr / 10.0))
    var energy = [Double](repeating: 0, count: n / sub)

    var first = n
    var last = -1
    var x1 = 0.0; var x2 = 0.0; var y1 = 0.0; var y2 = 0.0; var z1 = 0.0; var z2 = 0.0
    var acc = 0.0; var k = 0; var j = 0; var dn = 1e-20
    for i in 0..<n {
      let s = Double(pcm[i])
      if s > 0.008 || s < -0.008 {
        if i < first { first = i }
        if i > last { last = i }
      }
      dn = -dn
      let x0 = s + dn
      let y0 = shelf[0] * x0 + shelf[1] * x1 + shelf[2] * x2 - shelf[3] * y1 - shelf[4] * y2
      let z0 = hp[0] * y0 + hp[1] * y1 + hp[2] * y2 - hp[3] * z1 - hp[4] * z2
      x2 = x1; x1 = x0; y2 = y1; y1 = y0; z2 = z1; z1 = z0
      acc += z0 * z0
      k += 1
      if k == sub {
        if j < energy.count { energy[j] = acc; j += 1 }
        acc = 0; k = 0
      }
    }

    let margin = max(1, Int(sr * 0.04))
    let headAt = last < 0 ? 0 : max(0, first - margin)
    let endAt = last < 0 ? n : min(n, last + margin + 1)

    func gatedMean(_ floorVal: Double) -> Double {
      var sum = 0.0
      var count = 0
      var b = 0
      while b + 4 <= energy.count {
        let z = (energy[b] + energy[b + 1] + energy[b + 2] + energy[b + 3]) / (4.0 * Double(sub))
        if z > floorVal { sum += z; count += 1 }
        b += 1
      }
      return count > 0 ? sum / Double(count) : 0
    }

    let absGate = pow(10.0, (-70.0 + 0.691) / 10.0)
    let absMean = (sr >= 8000 && Double(n) >= sr) ? gatedMean(absGate) : 0
    let relMean = absMean > 0 ? gatedMean(max(absGate, absMean / 10.0)) : 0
    let lufs: Double? = relMean > 0 ? -0.691 + 10.0 * log10(relMean) : nil

    let span = Int(round(15.0 * sr))
    let onset = musicOnset(pcm, sr: sr)
    let intro = beatGrid(pcm, sr: sr, lo: headAt, hi: min(endAt, headAt + span), anchor: headAt, first: true)
    let outro = beatGrid(pcm, sr: sr, lo: max(headAt, endAt - span), hi: endAt, anchor: endAt, first: false)

    return [
      "head": Double(headAt) / sr,
      "tail": Double(n - endAt) / sr,
      "lufs": lufs,
      "onset": onset,
      "intro": intro,
      "outro": outro,
    ]
  }

  private static func highShelfCoefs(_ f0: Double, _ dbGain: Double, _ q: Double, _ fs: Double) -> [Double] {
    let k = tan(Double.pi * f0 / fs)
    let vh = pow(10.0, dbGain / 20.0)
    let vb = pow(vh, 0.4996667741545416)
    let a0 = 1.0 + k / q + k * k
    return [
      (vh + (vb * k) / q + k * k) / a0,
      (2.0 * (k * k - vh)) / a0,
      (vh - (vb * k) / q + k * k) / a0,
      (2.0 * (k * k - 1.0)) / a0,
      (1.0 - k / q + k * k) / a0,
    ]
  }

  private static func highPassCoefs(_ f0: Double, _ q: Double, _ fs: Double) -> [Double] {
    let k = tan(Double.pi * f0 / fs)
    let a0 = 1.0 + k / q + k * k
    return [1.0, -2.0, 1.0, (2.0 * (k * k - 1.0)) / a0, (1.0 - k / q + k * k) / a0]
  }

  private static func musicOnset(_ pcm: [Float], sr: Double) -> Double? {
    let win = max(1, Int(sr * 0.5))
    let total = min(pcm.count, Int(sr * 75.0))
    let windows = total / win
    if windows < 8 { return nil }
    var run = 0
    for w in 0..<windows {
      var sum = 0.0
      let base = w * win
      var i = 0
      while i < win {
        let v = Double(pcm[base + i])
        sum += v * v
        i += 2
      }
      let rms = sqrt((sum * 2.0) / Double(win))
      if rms > 0.055 {
        run += 1
        if run >= 4 { return Double(max(0, (w - 3) * win)) / sr }
      } else {
        run = 0
      }
    }
    return nil
  }

  private static func beatGrid(_ pcm: [Float], sr: Double, lo: Int, hi: Int, anchor: Int, first: Bool) -> [String: Any]? {
    let hop = max(1, Int(round(sr / 86.0)))
    let from = max(0, lo - 4 * hop)
    let to = min(pcm.count, hi + 4 * hop)
    let win = hop * 2
    let frames = (to - from - win) / hop
    if frames < 64 { return nil }

    var env = [Double](repeating: 0, count: frames - 1)
    var prev = 0.0
    var hasEnergy = false
    for f in 0..<frames {
      var sum = 0.0
      let base = from + f * hop
      for i in base..<(base + win) {
        let v = Double(pcm[i])
        sum += v * v
      }
      let e = sqrt(sum / Double(win))
      if f > 0 {
        let d = max(0.0, e - prev)
        env[f - 1] = d
        if d > 0 { hasEnergy = true }
      }
      prev = e
    }
    guard hasEnergy else { return nil }

    let fps = sr / Double(hop)
    let mean = env.reduce(0, +) / Double(max(1, env.count))
    let onset = env.map { $0 - mean }
    let sumSq = onset.reduce(0) { $0 + $1 * $1 }
    guard sumSq > 0 else { return nil }

    let minLag = max(1, Int(floor((60.0 / 220.0) * fps)))
    let maxLag = min(onset.count - 1, Int(ceil((60.0 / 50.0) * fps)))
    if minLag > maxLag { return nil }
    var bestLag = 0
    var bestVal = 0.0
    for lag in minLag...maxLag {
      var dot = 0.0
      for f in 0..<(onset.count - lag) { dot += onset[f] * onset[f + lag] }
      let norm = (dot / sumSq) * Double(onset.count)
      var bpm = (60.0 * fps) / Double(lag)
      while bpm < 85.0 { bpm *= 2.0 }
      while bpm > 180.0 { bpm /= 2.0 }
      let val = norm * (bpm >= 85.0 && bpm <= 180.0 ? 1.0 : 0.55)
      if val > bestVal { bestVal = val; bestLag = lag }
    }
    guard bestLag > 0, min(1.0, max(0.0, bestVal)) >= 0.08 else { return nil }
    var coarse = (60.0 * fps) / Double(bestLag)
    while coarse < 85.0 { coarse *= 2.0 }
    while coarse > 180.0 { coarse /= 2.0 }

    let p0 = (60.0 * fps) / coarse
    var best = -1.0
    var period = p0
    var phase = 0.0
    for step in -30...30 {
      let p = p0 * (1.0 + Double(step) / 1000.0)
      var ph = 0.0
      while ph < p {
        var sum = 0.0
        var count = 0
        var x = ph
        while x < Double(env.count) - 0.5 {
          sum += env[min(env.count - 1, max(0, Int(round(x))))]
          count += 1
          x += p
        }
        if count > 0, sum / Double(count) > best {
          best = sum / Double(count)
          period = p
          phase = ph
        }
        ph += 1.0
      }
    }
    let a = Double(anchor - from) / Double(hop) - 2.5
    let beat = phase + (first ? ceil((a - 0.5 - phase) / period) : ceil((a - phase) / period) - 1.0) * period
    var at = beat
    var peak = 0.0
    for f in max(0, Int(round(beat)) - 2)...min(env.count - 1, Int(round(beat)) + 2) {
      if env[f] > peak { peak = env[f]; at = Double(f) }
    }
    return [
      "bpm": (60.0 * fps) / period,
      "at": max(0.0, (Double(from) + (at + 2.5) * Double(hop)) / sr),
    ]
  }
}

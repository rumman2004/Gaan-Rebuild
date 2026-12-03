import AVFoundation
import AVKit
import AudioToolbox
import CoreGraphics
import ExpoModulesCore
import Foundation
import MediaPlayer
import MediaToolbox
import UIKit
import WebKit

private final class TapWrapper {
  unowned let ctx: GaanEqTapContext
  init(_ ctx: GaanEqTapContext) {
    self.ctx = ctx
  }
}

private func tapInit(tap: MTAudioProcessingTap, clientInfo: UnsafeMutableRawPointer?, tapStorageOut: UnsafeMutablePointer<UnsafeMutableRawPointer?>) {
  tapStorageOut.pointee = clientInfo
}

private func tapFinalize(tap: MTAudioProcessingTap) {
  let storage = MTAudioProcessingTapGetStorage(tap)
  Unmanaged<TapWrapper>.fromOpaque(storage).release()
}

private func tapPrepare(tap: MTAudioProcessingTap, maxFrames: CMItemCount, processingFormat: UnsafePointer<AudioStreamBasicDescription>) {
  let storage = MTAudioProcessingTapGetStorage(tap)
  let wrapper = Unmanaged<TapWrapper>.fromOpaque(storage).takeUnretainedValue()
  wrapper.ctx.setSampleRate(Float(processingFormat.pointee.mSampleRate))
}

private func tapUnprepare(tap: MTAudioProcessingTap) {}

private func tapProcess(
  tap: MTAudioProcessingTap,
  numberFrames: CMItemCount,
  flags: MTAudioProcessingTapFlags,
  bufferListInOut: UnsafeMutablePointer<AudioBufferList>,
  numberFramesOut: UnsafeMutablePointer<CMItemCount>,
  flagsOut: UnsafeMutablePointer<MTAudioProcessingTapFlags>
) {
  var timeRange = CMTimeRange.zero
  let status = MTAudioProcessingTapGetSourceAudio(tap, numberFrames, bufferListInOut, flagsOut, &timeRange, numberFramesOut)
  guard status == noErr else { return }
  let storage = MTAudioProcessingTapGetStorage(tap)
  let wrapper = Unmanaged<TapWrapper>.fromOpaque(storage).takeUnretainedValue()
  wrapper.ctx.process(bufferList: bufferListInOut, frameCount: Int(numberFramesOut.pointee))
}

public class GaanAudioModule: Module {
  private var playerA: AVPlayer?
  private var playerB: AVPlayer?
  private var timeObserverA: Any?
  private var timeObserverB: Any?
  private var endObserverA: NSObjectProtocol?
  private var endObserverB: NSObjectProtocol?
  private var statusObsA: NSKeyValueObservation?
  private var statusObsB: NSKeyValueObservation?
  private var routeObserver: NSObjectProtocol?
  private var interruptObserver: NSObjectProtocol?

  private var deckPlaying: [String: Bool] = ["A": false, "B": false]
  private var deckVolume: [String: Float] = ["A": 1.0, "B": 0.0]
  private var currentRate: Float = 1.0
  private var tonePlayer: AVAudioPlayer?
  private var lastArtworkUrl: String?
  private var cachedArtwork: UIImage?
  private let eqContext = GaanEqTapContext()
  private let leaseQueue = DispatchQueue(label: "com.gaan.audio.playback-lease")
  private var leaseTimer: DispatchSourceTimer?
  private var playbackLeaseRequired = false
  private var playbackLeaseAccount: String?
  private var playbackLeaseInstance: String?
  private var playbackLeaseEpoch: Int64 = -1
  private var playbackLeaseDeadline: TimeInterval = 0

  public required init(appContext: AppContext) {
    super.init(appContext: appContext)
  }

  public func definition() -> ModuleDefinition {
    Name("GaanAudio")

    Events("onProgress", "onEnded", "onError", "onRemoteAction", "onFftBins", "onDeviceChange", "onLeaseExpired")

    OnCreate {
      self.configureAudioSession()
      self.eqContext.onFftBins = { [weak self] bins in
        DispatchQueue.main.async {
          self?.sendEvent("onFftBins", ["bins": bins])
        }
      }
      self.registerRemoteCommands()
      self.registerSessionNotifications()
    }

    OnDestroy {
      self.cleanup()
    }

    AsyncFunction("load") { (deck: String, uri: String, headers: [String: String], startSec: Double) async throws in
      try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
        DispatchQueue.main.async {
          do {
            try self.requirePlaybackLease()
            self.loadDeck(deck: deck, uriStr: uri, headers: headers, startSec: startSec)
            continuation.resume()
          } catch { continuation.resume(throwing: error) }
        }
      }
    }

    AsyncFunction("play") { (deck: String) async throws in
      try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
        DispatchQueue.main.async {
          do {
            try self.requirePlaybackLease()
            self.deckPlaying[deck] = true
            self.playerFor(deck)?.playImmediately(atRate: self.currentRate)
            continuation.resume()
          } catch { continuation.resume(throwing: error) }
        }
      }
    }

    AsyncFunction("pause") { (deck: String) in
      DispatchQueue.main.async {
        self.deckPlaying[deck] = false
        self.playerFor(deck)?.pause()
      }
    }

    AsyncFunction("stop") { (deck: String) async in
      await withCheckedContinuation { (continuation: CheckedContinuation<Void, Never>) in
        DispatchQueue.main.async {
          self.deckPlaying[deck] = false
          self.teardownDeck(deck)
          continuation.resume()
        }
      }
    }

    AsyncFunction("setPlaybackLeaseRequired") { (required: Bool) in
      self.leaseQueue.sync {
        self.playbackLeaseRequired = required
        if !required { self.clearLeaseLocked() }
      }
    }

    AsyncFunction("setPlaybackLease") { (accountId: String, instanceId: String, ownerEpoch: Double, durationMs: Double) throws in
      try self.setPlaybackLease(accountId: accountId, instanceId: instanceId, ownerEpoch: ownerEpoch, durationMs: durationMs)
    }

    AsyncFunction("clearPlaybackLease") {
      self.clearPlaybackLease(stopAudio: true, emitExpiry: false)
    }

    AsyncFunction("seek") { (deck: String, sec: Double) in
      DispatchQueue.main.async {
        let t = CMTime(seconds: max(0, sec), preferredTimescale: 1000)
        self.playerFor(deck)?.seek(to: t, toleranceBefore: .zero, toleranceAfter: .zero)
      }
    }

    AsyncFunction("setDeckVolume") { (deck: String, volume: Double) in
      DispatchQueue.main.async {
        let v = Float(min(1.0, max(0.0, volume)))
        self.deckVolume[deck] = v
        self.playerFor(deck)?.volume = v
      }
    }

    AsyncFunction("setPlaybackRate") { (rate: Double) in
      DispatchQueue.main.async {
        self.currentRate = Float(min(2.0, max(0.5, rate)))
        if self.deckPlaying["A"] == true { self.playerA?.rate = self.currentRate }
        if self.deckPlaying["B"] == true { self.playerB?.rate = self.currentRate }
      }
    }

    AsyncFunction("setEq") { (enabled: Bool, gains: [Double], autoHeadroom: Bool) in
      self.eqContext.update(enabled: enabled, gains: gains, autoHeadroom: autoHeadroom)
    }

    AsyncFunction("setSkipSilence") { (_: Bool) in
      // Leading & trailing silence trim handled cleanly via JS/native TrackAnalysis edges
    }

    AsyncFunction("setNowPlaying") { (meta: [String: Any]?, playing: Bool, position: Double) in
      DispatchQueue.main.async {
        self.updateNowPlayingInfo(meta: meta, playing: playing, position: position)
      }
    }

    AsyncFunction("getOutputDevices") { () -> [[String: Any]] in
      return self.listOutputs()
    }

    AsyncFunction("setOutputDevice") { (_: String) -> Bool in
      DispatchQueue.main.async {
        self.showRoutePickerView()
      }
      return true
    }

    AsyncFunction("showAirPlayPicker") {
      DispatchQueue.main.async {
        self.showRoutePickerView()
      }
    }

    AsyncFunction("extractMetadata") { (uri: String) async -> [String: Any]? in
      return await self.extractMetadataNative(uriStr: uri)
    }

    AsyncFunction("getCookiesForUrl") { (urlStr: String) async -> [String: String] in
      guard let url = URL(string: urlStr), let host = url.host?.lowercased() else { return [:] }
      return await withCheckedContinuation { cont in
        DispatchQueue.main.async {
          WKWebsiteDataStore.default().httpCookieStore.getAllCookies { cookies in
            var map: [String: String] = [:]
            for c in cookies {
              let domain = c.domain.trimmingCharacters(in: CharacterSet(charactersIn: ".")).lowercased()
              if host == domain || host.hasSuffix(".\(domain)") {
                map[c.name] = c.value
              }
            }
            cont.resume(returning: map)
          }
        }
      }
    }

    AsyncFunction("clearWebCookies") { (domain: String) async in
      await withCheckedContinuation { cont in
        DispatchQueue.main.async {
          let store = WKWebsiteDataStore.default().httpCookieStore
          store.getAllCookies { cookies in
            let group = DispatchGroup()
            for c in cookies {
              if domain.isEmpty || c.domain.localizedCaseInsensitiveContains(domain) {
                group.enter()
                store.delete(c) { group.leave() }
              }
            }
            group.notify(queue: .main) { cont.resume() }
          }
        }
      }
    }

    AsyncFunction("playToneBurst") { (assetUri: String) in
      guard let url = self.urlFromString(assetUri) else { return }
      DispatchQueue.main.async {
        do {
          self.tonePlayer = try AVAudioPlayer(contentsOf: url)
          self.tonePlayer?.prepareToPlay()
          self.tonePlayer?.play()
        } catch {}
      }
    }

    AsyncFunction("sampleImageRgba") { (uri: String, size: Int) async -> String? in
      return self.sampleImageRgbaNative(uriStr: uri, size: min(128, max(16, size)))
    }

    AsyncFunction("analyzeTrackUri") { (uri: String, headers: [String: String], durationSec: Double) async -> [String: Any?]? in
      guard let url = self.urlFromString(uri) else { return nil }
      return await GaanAudioAnalyzer.analyze(url: url, headers: headers, durationHintSec: durationSec)
    }
  }

  private func configureAudioSession() {
    let session = AVAudioSession.sharedInstance()
    do {
      try session.setCategory(.playback, mode: .default, options: [.allowAirPlay, .allowBluetoothA2DP])
      try session.setActive(true)
    } catch {}
  }

  private func monotonicNow() -> TimeInterval {
    ProcessInfo.processInfo.systemUptime
  }

  private func requirePlaybackLease() throws {
    let valid = leaseQueue.sync {
      !playbackLeaseRequired || (playbackLeaseAccount != nil && playbackLeaseInstance != nil && playbackLeaseDeadline > monotonicNow())
    }
    if !valid {
      expirePlaybackLease()
      throw NSError(domain: "GaanAudio", code: 1, userInfo: [NSLocalizedDescriptionKey: "PLAYBACK_LEASE_EXPIRED"])
    }
  }

  private func setPlaybackLease(accountId: String, instanceId: String, ownerEpoch: Double, durationMs: Double) throws {
    guard ownerEpoch.isFinite, ownerEpoch >= 0, ownerEpoch.rounded() == ownerEpoch else {
      throw NSError(domain: "GaanAudio", code: 2, userInfo: [NSLocalizedDescriptionKey: "PLAYBACK_INVALID_LEASE"])
    }
    let epoch = Int64(ownerEpoch)
    let accepted = leaseQueue.sync { () -> Bool in
      if let account = playbackLeaseAccount, account != accountId {
        playbackLeaseEpoch = -1
        playbackLeaseInstance = nil
      }
      if epoch < playbackLeaseEpoch {
        return false
      }
      playbackLeaseRequired = true
      playbackLeaseAccount = accountId
      playbackLeaseInstance = instanceId
      playbackLeaseEpoch = epoch
      playbackLeaseDeadline = monotonicNow() + max(0, durationMs) / 1000
      armLeaseTimerLocked()
      return true
    }
    guard accepted else { throw NSError(domain: "GaanAudio", code: 3, userInfo: [NSLocalizedDescriptionKey: "PLAYBACK_STALE_STATE"]) }
  }

  private func armLeaseTimerLocked() {
    leaseTimer?.setEventHandler {}
    leaseTimer?.cancel()
    let timer = DispatchSource.makeTimerSource(queue: leaseQueue)
    let deadline = playbackLeaseDeadline
    timer.schedule(deadline: .now() + max(0.001, deadline - monotonicNow()))
    timer.setEventHandler { [weak self] in
      guard let self else { return }
      let expired = self.playbackLeaseDeadline == deadline && self.playbackLeaseRequired && self.playbackLeaseDeadline <= self.monotonicNow()
      if expired {
        let epoch = self.playbackLeaseEpoch
        self.clearLeaseLocked()
        self.finishLeaseExpiry(epoch)
      }
    }
    leaseTimer = timer
    timer.resume()
  }

  private func clearLeaseLocked() {
    leaseTimer?.cancel()
    leaseTimer = nil
    playbackLeaseAccount = nil
    playbackLeaseInstance = nil
    playbackLeaseDeadline = 0
  }

  private func clearPlaybackLease(stopAudio: Bool, emitExpiry: Bool) {
    let epoch = leaseQueue.sync { () -> Int64 in
      let value = playbackLeaseEpoch
      clearLeaseLocked()
      return value
    }
    finishLeaseExpiry(epoch, stopAudio: stopAudio, emitExpiry: emitExpiry)
  }

  private func expirePlaybackLease() {
    clearPlaybackLease(stopAudio: true, emitExpiry: true)
  }

  private func finishLeaseExpiry(_ epoch: Int64, stopAudio: Bool = true, emitExpiry: Bool = true) {
    if stopAudio {
      DispatchQueue.main.async { [weak self] in
        guard let self else { return }
        self.teardownDeck("A")
        self.teardownDeck("B")
        self.updateNowPlayingInfo(meta: nil, playing: false, position: 0)
      }
    }
    if emitExpiry {
      DispatchQueue.main.async { [weak self] in self?.sendEvent("onLeaseExpired", ["ownerEpoch": epoch]) }
    }
  }

  private func urlFromString(_ s: String) -> URL? {
    if s.hasPrefix("/") { return URL(fileURLWithPath: s) }
    return URL(string: s)
  }

  private func playerFor(_ deck: String) -> AVPlayer? {
    return deck == "B" ? playerB : playerA
  }

  private func teardownDeck(_ deck: String) {
    if deck == "B" {
      if let obs = timeObserverB { playerB?.removeTimeObserver(obs); timeObserverB = nil }
      if let endObs = endObserverB { NotificationCenter.default.removeObserver(endObs); endObserverB = nil }
      statusObsB?.invalidate(); statusObsB = nil
      playerB?.pause()
      playerB?.replaceCurrentItem(with: nil)
    } else {
      if let obs = timeObserverA { playerA?.removeTimeObserver(obs); timeObserverA = nil }
      if let endObs = endObserverA { NotificationCenter.default.removeObserver(endObs); endObserverA = nil }
      statusObsA?.invalidate(); statusObsA = nil
      playerA?.pause()
      playerA?.replaceCurrentItem(with: nil)
    }
  }

  private func loadDeck(deck: String, uriStr: String, headers: [String: String], startSec: Double) {
    teardownDeck(deck)
    guard let url = urlFromString(uriStr) else {
      sendEvent("onError", ["deck": deck, "message": "Invalid URI"])
      return
    }
    let options: [String: Any]? = headers.isEmpty ? nil : ["AVURLAssetHTTPHeaderFieldsKey": headers]
    let asset = AVURLAsset(url: url, options: options)
    let item = AVPlayerItem(asset: asset)
    item.audioTimePitchAlgorithm = .timeDomain

    // Attach 10-band EQ + Limiter + FFT tap asynchronously once tracks load
    Task { [weak self, weak item] in
      guard let self = self, let item = item else { return }
      if let track = try? await asset.loadTracks(withMediaType: .audio).first {
        await MainActor.run {
          if let mix = self.buildAudioMix(for: track) {
            item.audioMix = mix
          }
        }
      }
    }

    let player = AVPlayer(playerItem: item)
    player.automaticallyWaitsToMinimizeStalling = true
    player.volume = deckVolume[deck] ?? (deck == "A" ? 1.0 : 0.0)
    if deck == "B" { playerB = player } else { playerA = player }

    if startSec > 0 {
      player.seek(to: CMTime(seconds: startSec, preferredTimescale: 1000))
    }

    let interval = CMTime(seconds: 0.125, preferredTimescale: 1000)
    let tObs = player.addPeriodicTimeObserver(forInterval: interval, queue: .main) { [weak self, weak player] time in
      guard let self = self, let p = player else { return }
      let dur = p.currentItem?.duration.seconds ?? 0
      self.sendEvent("onProgress", [
        "deck": deck,
        "position": time.seconds.isFinite ? max(0, time.seconds) : 0,
        "duration": dur.isFinite ? max(0, dur) : 0,
        "playing": p.rate > 0,
      ])
    }

    let endObs = NotificationCenter.default.addObserver(
      forName: .AVPlayerItemDidPlayToEndTime,
      object: item,
      queue: .main
    ) { [weak self] _ in
      self?.sendEvent("onEnded", ["deck": deck])
    }

    let sObs = item.observe(\.status, options: [.new]) { [weak self] it, _ in
      if it.status == .failed {
        DispatchQueue.main.async {
          self?.sendEvent("onError", ["deck": deck, "message": it.error?.localizedDescription ?? "Playback failed"])
        }
      }
    }

    if deck == "B" {
      timeObserverB = tObs
      endObserverB = endObs
      statusObsB = sObs
    } else {
      timeObserverA = tObs
      endObserverA = endObs
      statusObsA = sObs
    }
  }

  private func buildAudioMix(for track: AVAssetTrack) -> AVAudioMix? {
    let unmanagedWrapper = Unmanaged.passRetained(TapWrapper(eqContext))
    var callbacks = MTAudioProcessingTapCallbacks(
      version: kMTAudioProcessingTapCallbacksVersion_0,
      clientInfo: unmanagedWrapper.toOpaque(),
      init: tapInit,
      finalize: tapFinalize,
      prepare: tapPrepare,
      unprepare: tapUnprepare,
      process: tapProcess
    )
    var tap: MTAudioProcessingTap?
    let err = MTAudioProcessingTapCreate(kCFAllocatorDefault, &callbacks, kMTAudioProcessingTapCreationFlag_PostEffects, &tap)
    guard err == noErr, let createdTap = tap else {
      unmanagedWrapper.release()
      return nil
    }
    let params = AVMutableAudioMixInputParameters(track: track)
    params.audioTapProcessor = createdTap
    let mix = AVMutableAudioMix()
    mix.inputParameters = [params]
    return mix
  }

  private func registerRemoteCommands() {
    let rc = MPRemoteCommandCenter.shared()
    rc.playCommand.addTarget { [weak self] _ in
      self?.sendEvent("onRemoteAction", ["action": "play"])
      return .success
    }
    rc.pauseCommand.addTarget { [weak self] _ in
      self?.sendEvent("onRemoteAction", ["action": "pause"])
      return .success
    }
    rc.togglePlayPauseCommand.addTarget { [weak self] _ in
      self?.sendEvent("onRemoteAction", ["action": "toggle"])
      return .success
    }
    rc.nextTrackCommand.addTarget { [weak self] _ in
      self?.sendEvent("onRemoteAction", ["action": "next"])
      return .success
    }
    rc.previousTrackCommand.addTarget { [weak self] _ in
      self?.sendEvent("onRemoteAction", ["action": "previous"])
      return .success
    }
    rc.changePlaybackPositionCommand.addTarget { [weak self] event in
      guard let e = event as? MPChangePlaybackPositionCommandEvent else { return .commandFailed }
      self?.sendEvent("onRemoteAction", ["action": "seek", "seekTime": e.positionTime])
      return .success
    }
  }

  private func registerSessionNotifications() {
    routeObserver = NotificationCenter.default.addObserver(
      forName: AVAudioSession.routeChangeNotification,
      object: nil,
      queue: .main
    ) { [weak self] note in
      self?.sendEvent("onDeviceChange", [:])
      if let reasonRaw = note.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt,
         let reason = AVAudioSession.RouteChangeReason(rawValue: reasonRaw),
         reason == .oldDeviceUnavailable {
        self?.sendEvent("onRemoteAction", ["action": "pause"])
      }
    }
    interruptObserver = NotificationCenter.default.addObserver(
      forName: AVAudioSession.interruptionNotification,
      object: nil,
      queue: .main
    ) { [weak self] note in
      if let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
         let type = AVAudioSession.InterruptionType(rawValue: raw) {
        if type == .began {
          self?.sendEvent("onRemoteAction", ["action": "pause"])
        } else if let optRaw = note.userInfo?[AVAudioSessionInterruptionOptionKey] as? UInt {
          let opts = AVAudioSession.InterruptionOptions(rawValue: optRaw)
          if opts.contains(.shouldResume) {
            self?.sendEvent("onRemoteAction", ["action": "resumeRequested"])
          }
        }
      }
    }
  }

  private func updateNowPlayingInfo(meta: [String: Any]?, playing: Bool, position: Double) {
    let center = MPNowPlayingInfoCenter.default()
    guard let meta = meta else {
      center.nowPlayingInfo = nil
      return
    }
    var info: [String: Any] = [
      MPMediaItemPropertyTitle: (meta["title"] as? String) ?? "",
      MPMediaItemPropertyArtist: (meta["artist"] as? String) ?? "",
      MPMediaItemPropertyAlbumTitle: (meta["album"] as? String) ?? "GAAN",
      MPMediaItemPropertyPlaybackDuration: (meta["duration"] as? Double) ?? 0,
      MPNowPlayingInfoPropertyElapsedPlaybackTime: max(0, position),
      MPNowPlayingInfoPropertyPlaybackRate: playing ? Double(currentRate) : 0.0,
    ]
    if let img = cachedArtwork {
      info[MPMediaItemPropertyArtwork] = MPMediaItemArtwork(boundsSize: img.size) { _ in img }
    }
    center.nowPlayingInfo = info

    let artUrl = meta["artworkUri"] as? String
    if let uri = artUrl, uri != lastArtworkUrl {
      lastArtworkUrl = uri
      cachedArtwork = nil
      if let url = urlFromString(uri) {
        URLSession.shared.dataTask(with: url) { [weak self] data, _, _ in
          guard let self = self, let d = data, let img = UIImage(data: d) else { return }
          DispatchQueue.main.async {
            if self.lastArtworkUrl == uri {
              self.cachedArtwork = img
              if var cur = MPNowPlayingInfoCenter.default().nowPlayingInfo {
                cur[MPMediaItemPropertyArtwork] = MPMediaItemArtwork(boundsSize: img.size) { _ in img }
                MPNowPlayingInfoCenter.default().nowPlayingInfo = cur
              }
            }
          }
        }.resume()
      }
    }
  }

  private func listOutputs() -> [[String: Any]] {
    let route = AVAudioSession.sharedInstance().currentRoute
    var out: [[String: Any]] = []
    for port in route.outputs {
      let type: String
      switch port.portType {
      case .airPlay: type = "airplay"
      case .bluetoothA2DP, .bluetoothLE, .bluetoothHFP: type = "bluetooth"
      case .headphones, .usbAudio: type = "wired"
      default: type = "speaker"
      }
      out.append([
        "id": port.uid,
        "name": port.portName,
        "type": type,
        "active": true,
      ])
    }
    return out.isEmpty ? [["id": "default", "name": "iPhone Speaker", "type": "speaker", "active": true]] : out
  }

  private func showRoutePickerView() {
    guard let scene = UIApplication.shared.connectedScenes.first as? UIWindowScene,
          let root = scene.windows.first(where: { $0.isKeyWindow })?.rootViewController else { return }
    let picker = AVRoutePickerView(frame: .zero)
    picker.isHidden = true
    root.view.addSubview(picker)
    for sub in picker.subviews {
      if let btn = sub as? UIButton {
        btn.sendActions(for: .touchUpInside)
        break
      }
    }
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) {
      picker.removeFromSuperview()
    }
  }

  private func extractMetadataNative(uriStr: String) async -> [String: Any]? {
    guard let url = urlFromString(uriStr) else { return nil }
    let asset = AVURLAsset(url: url)
    var out: [String: Any] = [:]
    do {
      let metadata = try await asset.load(.commonMetadata)
      for item in metadata {
        guard let key = item.commonKey else { continue }
        if key == .commonKeyTitle, let v = try? await item.load(.stringValue) { out["title"] = v }
        else if key == .commonKeyArtist, let v = try? await item.load(.stringValue) { out["artist"] = v }
        else if key == .commonKeyAlbumName, let v = try? await item.load(.stringValue) { out["album"] = v }
        else if key == .commonKeyArtwork, let data = try? await item.load(.dataValue) {
          out["artworkBase64"] = data.base64EncodedString()
          let isPng = data.count >= 2 && data[0] == 0x89 && data[1] == 0x50
          out["artworkExt"] = isPng ? "png" : "jpg"
        }
      }
      let dur = try? await asset.load(.duration)
      if let d = dur, d.seconds.isFinite { out["duration"] = d.seconds }
      if let lyrics = try? await asset.load(.lyrics), !lyrics.isEmpty { out["lyrics"] = lyrics }
    } catch {}
    return out.isEmpty ? nil : out
  }

  private func sampleImageRgbaNative(uriStr: String, size: Int) -> String? {
    guard let url = urlFromString(uriStr),
          let data = try? Data(contentsOf: url),
          let img = UIImage(data: data),
          let cgImg = img.cgImage else { return nil }
    let bytesPerRow = size * 4
    var rgba = [UInt8](repeating: 0, count: size * size * 4)
    let colorSpace = CGColorSpaceCreateDeviceRGB()
    guard let ctx = CGContext(
      data: &rgba,
      width: size,
      height: size,
      bitsPerComponent: 8,
      bytesPerRow: bytesPerRow,
      space: colorSpace,
      bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue
    ) else { return nil }
    ctx.draw(cgImg, in: CGRect(x: 0, y: 0, width: size, height: size))
    return Data(rgba).base64EncodedString()
  }

  private func cleanup() {
    teardownDeck("A")
    teardownDeck("B")
    if let r = routeObserver { NotificationCenter.default.removeObserver(r) }
    if let i = interruptObserver { NotificationCenter.default.removeObserver(i) }
  }
}

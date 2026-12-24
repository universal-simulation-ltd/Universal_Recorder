// Capture engine. Any combination of {microphone, system audio, screen, webcam}
// can be recorded at once. Audio routes through one Web Audio graph
//   sources → gain → analyser → MediaStreamDestination
// so metering and the recorded audio stay in sync, and mic + system audio become
// a real mix in a single track. When "screen" is chosen the screen video track is
// muxed in alongside that audio. When "webcam" is also on, the screen and camera
// are composited on a <canvas> (camera as a picture-in-picture overlay) and the
// canvas's captureStream video is recorded instead of the raw screen track. With
// webcam but no screen the camera is recorded full-frame. Recording uses
// MediaRecorder; everything stays on-device, nothing is uploaded.
import type { PipShape, RecordingBlobResult, Source, WebcamOverlay } from './types'

/**
 * A frame clock that keeps ticking when the tab is hidden.
 *
 * ⚠️ requestAnimationFrame stops the moment the page is hidden — another tab in
 * front, the window minimised, or (Chrome on macOS) fully covered by the app
 * being demoed. Screen + webcam is composited on a canvas each frame, so with a
 * rAF loop the recorded video froze on the last frame for exactly the stretch
 * the person was off showing something else, which is the whole point of a
 * screen recording. Main-thread timers are throttled in hidden tabs too (to
 * once a second, then once a minute), but a dedicated worker's timers are not,
 * and its messages are delivered to a hidden page. Falls back to rAF if a
 * worker can't be made.
 */
function startFrameClock(fps: number, onTick: () => void): () => void {
  try {
    const src = `setInterval(function(){postMessage(0)},${Math.round(1000 / fps)})`
    const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }))
    const worker = new Worker(url)
    URL.revokeObjectURL(url)
    worker.onmessage = () => onTick()
    return () => worker.terminate()
  } catch {
    let raf = 0
    const loop = () => {
      onTick()
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }
}

// The picture-in-picture overlay: draws the screen full-bleed on a canvas, then
// the webcam on top in one corner. Reads a live-mutable overlay config each frame
// so the corner/size can be changed while recording. captureStream() gives the
// composited video track that gets muxed into the recording.
class PipCompositor {
  private canvas = document.createElement('canvas')
  private ctx: CanvasRenderingContext2D
  private screenVideo = document.createElement('video')
  private webcamVideo = document.createElement('video')
  private stream: MediaStream
  private stopClock: () => void = () => {}
  private overlay: WebcamOverlay

  constructor(screenTrack: MediaStreamTrack, webcamTrack: MediaStreamTrack, overlay: WebcamOverlay) {
    this.overlay = overlay
    const s = screenTrack.getSettings()
    this.canvas.width = s.width && s.width > 0 ? s.width : 1280
    this.canvas.height = s.height && s.height > 0 ? s.height : 720
    const ctx = this.canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas 2D context is unavailable in this browser.')
    this.ctx = ctx

    for (const [el, track] of [
      [this.screenVideo, screenTrack],
      [this.webcamVideo, webcamTrack],
    ] as const) {
      el.srcObject = new MediaStream([track])
      el.muted = true
      el.playsInline = true
      // Kept out of the layout but on-screen: display:none pauses frame delivery
      // in some browsers, so we park it off to the side instead.
      el.style.cssText = 'position:fixed;left:-9999px;top:0;width:2px;height:2px;opacity:0;pointer-events:none'
      document.body.appendChild(el)
      void el.play().catch(() => {})
    }

    this.stream = this.canvas.captureStream(30)
    this.draw()
    this.stopClock = startFrameClock(30, this.draw)
  }

  setOverlay(overlay: WebcamOverlay) { this.overlay = overlay }

  get videoTrack(): MediaStreamTrack { return this.stream.getVideoTracks()[0] }

  private sizeFraction(): number {
    return this.overlay.size === 'lg' ? 0.30 : this.overlay.size === 'sm' ? 0.16 : 0.23
  }

  private draw = () => {
    const { ctx, canvas, screenVideo: sv, webcamVideo: wv } = this

    // Track the real screen resolution once it's known (a window/tab share can
    // report its size only after the first frame).
    if (sv.videoWidth > 0 && sv.videoHeight > 0) {
      if (canvas.width !== sv.videoWidth || canvas.height !== sv.videoHeight) {
        canvas.width = sv.videoWidth
        canvas.height = sv.videoHeight
      }
      ctx.drawImage(sv, 0, 0, canvas.width, canvas.height)
    } else {
      ctx.fillStyle = '#0f172a'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
    }

    if (wv.videoWidth > 0 && wv.videoHeight > 0) {
      const shape = this.overlay.shape ?? 'rounded'
      const margin = Math.max(16, Math.round(Math.min(canvas.width, canvas.height) * 0.03))
      const boxW = Math.round(canvas.width * this.sizeFraction())
      // Circle/square crop to a 1:1 box; rounded keeps the camera's aspect.
      const boxH = shape === 'rounded'
        ? Math.round(boxW * (wv.videoHeight / wv.videoWidth))
        : boxW

      // Free placement (drag) overrides the corner preset; clamp so the box
      // always stays fully inside the frame.
      let x: number
      let y: number
      if (this.overlay.x != null && this.overlay.y != null) {
        const maxX = Math.max(margin, canvas.width - boxW - margin)
        const maxY = Math.max(margin, canvas.height - boxH - margin)
        x = Math.min(Math.max(Math.round(this.overlay.x * canvas.width - boxW / 2), margin), maxX)
        y = Math.min(Math.max(Math.round(this.overlay.y * canvas.height - boxH / 2), margin), maxY)
      } else {
        const pos = this.overlay.position
        x = pos === 'bl' || pos === 'tl' ? margin : canvas.width - boxW - margin
        y = pos === 'tl' || pos === 'tr' ? margin : canvas.height - boxH - margin
      }
      const r = Math.min(24, Math.round(boxW * 0.08))

      ctx.save()
      // Drop shadow so the overlay reads as a distinct panel over any background.
      ctx.shadowColor = 'rgba(0,0,0,0.45)'
      ctx.shadowBlur = Math.round(boxW * 0.05)
      ctx.shadowOffsetY = Math.round(boxW * 0.02)
      this.pathShape(x, y, boxW, boxH, r, shape)
      ctx.fillStyle = '#000'
      ctx.fill()
      ctx.restore()

      ctx.save()
      this.pathShape(x, y, boxW, boxH, r, shape)
      ctx.clip()
      // "Cover" the box: crop the camera frame to the box's aspect, no stretching.
      const scale = Math.max(boxW / wv.videoWidth, boxH / wv.videoHeight)
      const dw = wv.videoWidth * scale
      const dh = wv.videoHeight * scale
      ctx.drawImage(wv, x + (boxW - dw) / 2, y + (boxH - dh) / 2, dw, dh)
      ctx.restore()

      // Hairline border to lift the overlay off the screen content.
      ctx.save()
      this.pathShape(x, y, boxW, boxH, r, shape)
      ctx.lineWidth = Math.max(2, Math.round(boxW * 0.012))
      ctx.strokeStyle = 'rgba(255,255,255,0.9)'
      ctx.stroke()
      ctx.restore()
    }
  }

  // Trace the overlay outline for the current shape onto ctx's path. 'circle'
  // inscribes a circle in the box; 'square' is a sharp rectangle; 'rounded' uses
  // the corner radius. Callers fill / clip / stroke the resulting path.
  private pathShape(x: number, y: number, w: number, h: number, r: number, shape: PipShape) {
    const ctx = this.ctx
    if (shape === 'circle') {
      ctx.beginPath()
      ctx.arc(x + w / 2, y + h / 2, Math.min(w, h) / 2, 0, Math.PI * 2)
      ctx.closePath()
      return
    }
    this.roundRect(x, y, w, h, shape === 'square' ? 0 : r)
  }

  private roundRect(x: number, y: number, w: number, h: number, r: number) {
    const ctx = this.ctx
    ctx.beginPath()
    if (r <= 0) {
      ctx.rect(x, y, w, h)
      return
    }
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(x, y, w, h, r)
      return
    }
    ctx.moveTo(x + r, y)
    ctx.arcTo(x + w, y, x + w, y + h, r)
    ctx.arcTo(x + w, y + h, x, y + h, r)
    ctx.arcTo(x, y + h, x, y, r)
    ctx.arcTo(x, y, x + w, y, r)
    ctx.closePath()
  }

  stop() {
    this.stopClock()
    this.stream.getTracks().forEach(t => t.stop())
    for (const el of [this.screenVideo, this.webcamVideo]) {
      el.srcObject = null
      el.remove()
    }
  }
}

function pickMime(hasVideo: boolean): string {
  // For screen video, prefer MP4 (H.264/AAC) — it plays in QuickTime, PowerPoint,
  // Windows Media Player and most editors, unlike WebM. Recent Chrome/Edge/Safari
  // can record it natively; Firefox can't, so we fall back to WebM there.
  const candidates = hasVideo
    ? [
        'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
        'video/mp4;codecs=avc1,mp4a',
        'video/mp4',
        'video/webm;codecs=vp9,opus',
        'video/webm;codecs=vp8,opus',
        'video/webm',
      ]
    : ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus']
  for (const c of candidates) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(c)) return c
  }
  return ''
}

// List the available microphones (labels populate only after mic permission).
export async function listMicrophones(): Promise<MediaDeviceInfo[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return []
  const devices = await navigator.mediaDevices.enumerateDevices()
  return devices.filter(d => d.kind === 'audioinput')
}

// List the available cameras (labels populate only after camera permission).
export async function listCameras(): Promise<MediaDeviceInfo[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return []
  const devices = await navigator.mediaDevices.enumerateDevices()
  return devices.filter(d => d.kind === 'videoinput')
}

export interface StartOptions {
  sources: Source[]
  deviceId?: string
  /** Which camera to use for the webcam overlay (when `webcam` is a source). */
  webcamDeviceId?: string
  /** Webcam picture-in-picture placement (when `webcam` is a source). */
  webcam?: WebcamOverlay
  /** Chrome hint that pre-selects the screen-picker pane: monitor | window | browser. */
  displaySurface?: 'monitor' | 'window' | 'browser'
  onLevel?: (level: number) => void
  /** Fired if a shared stream ends on its own (the browser's "Stop sharing")
   *  while recording. Ending it any earlier cancels the start instead. */
  onEnded?: () => void
  /** Every piece of the recording as it is made, for the copy kept in case of a crash. */
  onChunk?: (chunk: Blob, now: { mimeType: string; hasVideo: boolean; durationSec: number }) => void
  /** Non-fatal notice, e.g. system audio wasn't shared but we started anyway. */
  onWarning?: (message: string) => void
  /**
   * Play an audible beep countdown of this many seconds AFTER the media is
   * acquired (the screen picker is already confirmed) but BEFORE recording
   * begins. 0 / undefined → start immediately. The beeps go to the speakers
   * only, never into the recording. Handy when the user has switched to the app
   * they're demoing and can't see the page — the tones cue the real start.
   */
  countdownSeconds?: number
  /**
   * Mute the countdown's beeps ("Mute the countdown beep"). The countdown still
   * runs for `countdownSeconds` and still fires `onCountdownTick`, so the
   * on-screen count and the start timing are unchanged — only the sound goes.
   */
  countdownMuted?: boolean
  /** Called each second of the countdown with the number remaining (…3, 2, 1, 0). */
  onCountdownTick?: (secondsLeft: number) => void
}

export class AudioRecorder {
  private recorder?: MediaRecorder
  private chunks: Blob[] = []
  private tracks: MediaStreamTrack[] = []
  private ctx?: AudioContext
  private analyser?: AnalyserNode
  private raf = 0
  private onLevel?: (n: number) => void
  private onEnded?: () => void
  private endedFired = false
  private mime = ''
  private hasVideo = false
  private startedAt = 0
  private pausedAt = 0
  private pausedTotal = 0
  private compositor?: PipCompositor
  private preview?: MediaStream

  get mimeType(): string { return this.mime }

  /** Video-only, muted stream for a live self-view while recording (or undefined
   *  when there's no video source). Shares tracks with the recording. */
  get previewStream(): MediaStream | undefined { return this.preview }

  /** Move/resize the webcam overlay live while recording. No-op without a webcam. */
  setWebcamOverlay(overlay: WebcamOverlay): void { this.compositor?.setOverlay(overlay) }

  /**
   * Acquire the sources, run the countdown, start recording. Resolves true once
   * recording, or false if a source ended before then (the browser's "Stop
   * sharing" during the countdown): nothing was recorded and everything has been
   * released.
   */
  async start(opts: StartOptions): Promise<boolean> {
    const wantMic = opts.sources.includes('mic')
    const wantSystem = opts.sources.includes('system')
    const wantScreen = opts.sources.includes('screen')
    const wantWebcam = opts.sources.includes('webcam')
    if (!wantMic && !wantSystem && !wantScreen && !wantWebcam) {
      throw new Error('Choose at least one source to record.')
    }

    this.onLevel = opts.onLevel
    this.onEnded = opts.onEnded
    this.endedFired = false

    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    const ctx = new Ctor()
    this.ctx = ctx

    const destination = ctx.createMediaStreamDestination()
    const analyser = ctx.createAnalyser()
    analyser.fftSize = 1024
    analyser.connect(destination)
    this.analyser = analyser

    let audioConnected = false
    const addAudio = (stream: MediaStream) => {
      stream.getTracks().forEach(t => this.trackForCleanup(t))
      const src = ctx.createMediaStreamSource(stream)
      src.connect(analyser)
      audioConnected = true
    }

    // The raw screen-share video track (if any) and the raw webcam track (if any),
    // resolved below. The video that actually gets recorded is decided afterwards:
    // screen+webcam → composited canvas; webcam only → the camera full-frame.
    let screenTrack: MediaStreamTrack | undefined
    let webcamTrack: MediaStreamTrack | undefined
    let systemTracks: MediaStreamTrack[] = []

    try {
      // Microphone
      if (wantMic) {
        const mic = await navigator.mediaDevices.getUserMedia({
          audio: opts.deviceId ? { deviceId: { exact: opts.deviceId } } : true,
        })
        addAudio(mic)
      }

      // Screen video and/or system audio come from one getDisplayMedia prompt.
      // Chrome only exposes a system/tab audio track when video is also requested,
      // so we request video even for system-audio-only and drop it afterwards.
      if (wantSystem || wantScreen) {
        // `displaySurface` pre-selects the picker pane in Chrome (a hint — the
        // user still confirms; Firefox ignores it). We always request video (even
        // for system-audio-only) because Chrome only exposes system audio with it.
        const video: boolean | MediaTrackConstraints =
          opts.displaySurface ? ({ displaySurface: opts.displaySurface } as MediaTrackConstraints) : true
        const display = await navigator.mediaDevices.getDisplayMedia({ video, audio: wantSystem })
        const vids = display.getVideoTracks()
        const auds = display.getAudioTracks()

        if (wantScreen && vids.length > 0) {
          screenTrack = vids[0]
          this.trackForCleanup(screenTrack)
          vids.slice(1).forEach(t => t.stop())
        } else {
          vids.forEach(t => t.stop())
        }

        if (wantSystem && auds.length > 0) {
          addAudio(new MediaStream(auds))
          systemTracks = auds
        } else if (wantSystem) {
          // No system-audio track came back (the picker's "Share audio" wasn't
          // ticked, or this source can't share audio).
          if (!wantScreen && !audioConnected) {
            this.cleanup()
            throw new Error('No audio was shared. When the picker opens, choose a tab or screen and tick “Share audio”.')
          }
          opts.onWarning?.('System audio wasn’t shared, so it isn’t included — tick “Share audio” in the picker next time.')
        } else {
          auds.forEach(t => t.stop())
        }
      }

      // Webcam (getUserMedia video). Captured last so the screen picker comes
      // first, then the camera prompt.
      if (wantWebcam) {
        const cam = await navigator.mediaDevices.getUserMedia({
          video: opts.webcamDeviceId ? { deviceId: { exact: opts.webcamDeviceId } } : true,
        })
        const camVids = cam.getVideoTracks()
        if (camVids.length > 0) {
          webcamTrack = camVids[0]
          this.trackForCleanup(webcamTrack)
        }
      }
    } catch (err) {
      // A permission denial / cancelled picker leaves the graph half-built.
      this.cleanup()
      throw err
    }

    // Decide the recorded video track:
    //   screen + webcam → composite the camera onto the screen as a PiP overlay
    //   webcam only     → the camera full-frame
    //   screen only     → the raw screen track (unchanged behaviour)
    let videoTrack: MediaStreamTrack | undefined
    // The real capture tracks whose ending should stop the recording (the browser
    // "Stop sharing" bar / a camera being unplugged). The composited canvas track
    // never "ends" on its own, so we watch the sources instead.
    const endWatch: MediaStreamTrack[] = []
    if (screenTrack && webcamTrack) {
      this.compositor = new PipCompositor(screenTrack, webcamTrack, opts.webcam ?? { position: 'br', size: 'md' })
      videoTrack = this.compositor.videoTrack
      endWatch.push(screenTrack, webcamTrack)
    } else if (webcamTrack) {
      videoTrack = webcamTrack
      endWatch.push(webcamTrack)
    } else if (screenTrack) {
      videoTrack = screenTrack
      endWatch.push(screenTrack)
    }
    this.hasVideo = !!videoTrack

    await ctx.resume()
    this.mime = pickMime(this.hasVideo)

    // The recorded stream = the video (composite / camera / screen, if any) + the
    // single mixed audio track from the graph (only when something was connected).
    const recordedTracks: MediaStreamTrack[] = []
    if (videoTrack) recordedTracks.push(videoTrack)
    if (audioConnected) recordedTracks.push(...destination.stream.getAudioTracks())
    const recordStream = new MediaStream(recordedTracks)

    // Video-only, muted self-view for the UI while recording (shares the track).
    this.preview = videoTrack ? new MediaStream([videoTrack]) : undefined

    // Chrome hands over MP4 only at key frames, which can be many seconds apart.
    // One every two seconds keeps the crash copy (lib/takeBackup.ts) close behind.
    const options: MediaRecorderOptions & { videoKeyFrameIntervalDuration?: number } = {
      ...(this.mime ? { mimeType: this.mime } : {}),
      ...(this.hasVideo ? { videoKeyFrameIntervalDuration: 2000 } : {}),
    }
    this.recorder = new MediaRecorder(recordStream, options)
    this.chunks = []
    this.recorder.ondataavailable = e => {
      if (!e.data.size) return
      this.chunks.push(e.data)
      opts.onChunk?.(e.data, { mimeType: this.mime || (this.hasVideo ? 'video/webm' : 'audio/webm'), hasVideo: this.hasVideo, durationSec: this.elapsedSec() })
    }

    // Optional audible countdown: everything is captured and the screen picker is
    // confirmed, so beep the user in before the recorder actually starts. The
    // beeps play to the speakers only (not the recording graph), so they never
    // end up in the file.
    // System audio is watched here too: shared without the screen, it is the only
    // track that says the share has ended.
    const startWatch = screenTrack ? endWatch : [...endWatch, ...systemTracks]
    const sourceEnded = () => startWatch.some(t => t.readyState === 'ended')
    if (opts.countdownSeconds && opts.countdownSeconds > 0 && !sourceEnded()) {
      await this.playCountdown(opts.countdownSeconds, startWatch, opts.onCountdownTick, opts.countdownMuted)
    }

    // A source that ended before recording began leaves nothing to record.
    if (sourceEnded()) {
      this.cleanup()
      return false
    }

    // If the user stops sharing via the browser bar, end the recording cleanly.
    // Not attached any earlier: until the recorder runs there is nothing to save.
    endWatch.forEach(t => t.addEventListener('ended', this.handleTrackEnded))

    this.recorder.start(250)
    this.startedAt = performance.now()
    this.pausedTotal = 0
    this.meter()
    return true
  }

  /**
   * Beep once per second for `seconds`, then a distinct higher/longer tone at 0
   * that signals recording is about to begin. Resolves shortly after the final
   * tone so the caller can start the recorder. Uses the existing (already
   * resumed) AudioContext and routes to `ctx.destination` — the speakers — so
   * nothing is recorded. Silent (but still timed) if audio output is unavailable
   * or the user ticked "Mute the countdown beep". Resolves early, with no further
   * ticks, if any of `watch` ends; the caller's cleanup() silences the beeps.
   */
  private playCountdown(
    seconds: number,
    watch: MediaStreamTrack[],
    onTick?: (n: number) => void,
    muted = false,
  ): Promise<void> {
    const ctx = muted ? undefined : this.ctx
    const beep = (freq: number, dur: number, atSec: number) => {
      if (!ctx) return
      const t = ctx.currentTime + atSec
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.value = freq
      osc.connect(gain)
      gain.connect(ctx.destination)
      gain.gain.setValueAtTime(0.0001, t)
      gain.gain.exponentialRampToValueAtTime(0.3, t + 0.012)
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur)
      osc.start(t)
      osc.stop(t + dur + 0.03)
    }

    // One count-beep per second, then the distinct "go" tone on zero.
    for (let i = 0; i < seconds; i++) beep(880, 0.12, i)
    beep(1320, 0.26, seconds)

    return new Promise<void>(resolve => {
      let left = seconds
      let goTimer = 0
      const finish = () => {
        window.clearInterval(id)
        window.clearTimeout(goTimer)
        watch.forEach(t => t.removeEventListener('ended', finish))
        resolve()
      }
      onTick?.(left)
      const id = window.setInterval(() => {
        left -= 1
        onTick?.(Math.max(0, left))
        if (left <= 0) {
          window.clearInterval(id)
          // A short beat after the "go" tone before the recorder actually starts.
          goTimer = window.setTimeout(finish, 280)
        }
      }, 1000)
      watch.forEach(t => t.addEventListener('ended', finish))
    })
  }

  private trackForCleanup(t: MediaStreamTrack) { this.tracks.push(t) }

  private handleTrackEnded = () => {
    if (this.endedFired) return
    this.endedFired = true
    this.onEnded?.()
  }

  private meter = () => {
    if (!this.analyser) return
    const buf = new Uint8Array(this.analyser.fftSize)
    this.analyser.getByteTimeDomainData(buf)
    let peak = 0
    for (let i = 0; i < buf.length; i++) {
      const v = Math.abs(buf[i] - 128) / 128
      if (v > peak) peak = v
    }
    this.onLevel?.(peak)
    this.raf = requestAnimationFrame(this.meter)
  }

  pause(): void {
    if (this.recorder?.state === 'recording') {
      this.recorder.pause()
      this.pausedAt = performance.now()
      cancelAnimationFrame(this.raf)
      this.onLevel?.(0)
    }
  }

  resume(): void {
    if (this.recorder?.state === 'paused') {
      this.pausedTotal += performance.now() - this.pausedAt
      this.recorder.resume()
      this.meter()
    }
  }

  /** Elapsed recorded seconds, excluding paused time. */
  elapsedSec(): number {
    if (!this.startedAt) return 0
    const now = this.recorder?.state === 'paused' ? this.pausedAt : performance.now()
    return Math.max(0, (now - this.startedAt - this.pausedTotal) / 1000)
  }

  async stop(): Promise<RecordingBlobResult> {
    const durationSec = this.elapsedSec()
    const rec = this.recorder
    if (!rec) throw new Error('Not recording')
    const fallback = this.hasVideo ? 'video/webm' : 'audio/webm'
    const blob: Blob = await new Promise(resolve => {
      // A shared stream ending on its own (browser "Stop sharing") auto-stops the
      // recorder — by the time we're here it's already inactive with its final
      // chunk buffered, so build straight from the chunks instead of re-stopping.
      if (rec.state === 'inactive') {
        resolve(new Blob(this.chunks, { type: this.mime || fallback }))
        return
      }
      rec.onstop = () => resolve(new Blob(this.chunks, { type: this.mime || fallback }))
      rec.stop()
    })
    this.cleanup()
    return { blob, mimeType: this.mime || fallback, durationSec, hasVideo: this.hasVideo }
  }

  private cleanup(): void {
    cancelAnimationFrame(this.raf)
    this.compositor?.stop()
    this.compositor = undefined
    this.preview = undefined
    this.tracks.forEach(t => {
      t.removeEventListener('ended', this.handleTrackEnded)
      t.stop()
    })
    this.tracks = []
    if (this.ctx && this.ctx.state !== 'closed') void this.ctx.close()
    this.ctx = undefined
    this.analyser = undefined
    this.recorder = undefined
  }
}

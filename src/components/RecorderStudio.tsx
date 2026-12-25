import { useCallback, useEffect, useRef, useState } from 'react'
import { useKeepAwake, useLeaveWarning } from '@unisim/sdk'
import RecordingPlayer from './RecordingPlayer'
import { AudioRecorder, listCameras, listMicrophones } from '../lib/recorder'
import { FORMAT_META, toFormat } from '../lib/encode'
import { CONTAINER } from '../lib/layout'
import { clearRecordings, deleteRecording, listRecordings, saveRecording } from '../lib/localRecordings'
import { TakeBackup, discardUnfinished, findUnfinished, readUnfinished, type UnfinishedTake } from '../lib/takeBackup'
import type { Clip, ExportFormat, PipPosition, PipShape, PipSize, Source, StoredRecording, WebcamOverlay } from '../lib/types'
import OverlayDesigner from './OverlayDesigner'
import { useT } from '../i18n'
import { rich } from '../i18n/rich'
import { canSendToVideo, leaveForVideo } from '../lib/handoff'
import TrimControl from './TrimControl'
import { useThemeStore } from '../stores/themeStore'
import { COUNTDOWN_CHOICES, DEFAULT_COUNTDOWN_PREFS, clearCountdownPrefs, loadCountdownPrefs, saveCountdownPrefs } from '../lib/countdownPrefs'

type Status = 'idle' | 'recording' | 'paused' | 'done'

const SOURCES: { id: Source; label: string; blurb: string; icon: string }[] = [
  { id: 'mic',    label: 'Microphone',   blurb: 'Your voice / mic input',         icon: '🎙️' },
  { id: 'system', label: 'System audio', blurb: 'What is playing on this device',  icon: '🔊' },
  { id: 'screen', label: 'Screen',       blurb: 'Record your screen as video',     icon: '🖥️' },
  { id: 'webcam', label: 'Webcam',       blurb: 'Camera overlay (picture-in-picture)', icon: '📷' },
]

const PIP_POSITIONS: { id: PipPosition; label: string }[] = [
  { id: 'tl', label: 'Top left' },
  { id: 'tr', label: 'Top right' },
  { id: 'bl', label: 'Bottom left' },
  { id: 'br', label: 'Bottom right' },
]
const PIP_SIZES: { id: PipSize; label: string }[] = [
  { id: 'sm', label: 'Small' },
  { id: 'md', label: 'Medium' },
  { id: 'lg', label: 'Large' },
]
const PIP_SHAPES: { id: PipShape; label: string }[] = [
  { id: 'rounded', label: 'Rounded' },
  { id: 'square', label: 'Square' },
  { id: 'circle', label: 'Circle' },
]

// Persist the webcam overlay layout (shape/size/corner + any dragged position)
// on this device, so a user's custom setup survives a reload. Local-only —
// nothing about the overlay leaves the browser.
const OVERLAY_PREFS_KEY = 'universal-recorder:overlay'
interface OverlayPrefs {
  position: PipPosition
  size: PipSize
  shape: PipShape
  x: number | null
  y: number | null
}
const DEFAULT_OVERLAY_PREFS: OverlayPrefs = { position: 'br', size: 'md', shape: 'rounded', x: null, y: null }

function loadOverlayPrefs(): OverlayPrefs {
  try {
    const raw = localStorage.getItem(OVERLAY_PREFS_KEY)
    if (!raw) return DEFAULT_OVERLAY_PREFS
    const p = JSON.parse(raw) as Partial<OverlayPrefs>
    return {
      position: p.position ?? DEFAULT_OVERLAY_PREFS.position,
      size: p.size ?? DEFAULT_OVERLAY_PREFS.size,
      shape: p.shape ?? DEFAULT_OVERLAY_PREFS.shape,
      x: typeof p.x === 'number' ? p.x : null,
      y: typeof p.y === 'number' ? p.y : null,
    }
  } catch {
    return DEFAULT_OVERLAY_PREFS
  }
}

// The pre-record countdown prefs (beep mute + seconds) live in
// ../lib/countdownPrefs, with the key history and why the option is worded
// "Mute the countdown beep" (so it starts unticked while the beep still plays by
// default) and `seconds: 0` = "No countdown". They're there so the v2 → v3
// migration has a unit test.

// James, 2026-09-30: every Tune this app has a Reset to defaults. Recorder's own
// part is the two device-local prefs above — the webcam overlay layout and the
// countdown. App.tsx calls this from the navbar's onResetDefaults; it clears the
// keys, then tells a mounted studio to put its live controls back too (the
// studio owns that state, so an event is simpler than lifting it all to App).
// Recordings in IndexedDB are the user's documents, never touched here.
const RESET_PREFS_EVENT = 'universal-recorder:reset-prefs'
export function resetRecorderPrefs(): void {
  try {
    localStorage.removeItem(OVERLAY_PREFS_KEY)
  } catch { /* storage disabled — nothing was persisted */ }
  clearCountdownPrefs() // current key and the legacy v2 one
  window.dispatchEvent(new Event(RESET_PREFS_EVENT))
}

const AUDIO_FORMATS: ExportFormat[] = ['webm', 'mp3', 'wav']

// The real container extension of a recording (video is MP4 where the browser
// could record it, else WebM; audio is WebM natively).
function nativeExt(rec: StoredRecording): string {
  return rec.mimeType.includes('mp4') ? 'mp4' : 'webm'
}

// Human label for a recording's sources, tolerant of older records that stored a
// single `source` string ('mic' | 'system' | 'both') before multi-select.
function sourceLabels(rec: StoredRecording, tr: (text: string) => string): string {
  const legacy = (rec as unknown as { source?: string }).source
  const list: Source[] =
    rec.sources ?? (legacy === 'both' ? ['mic', 'system'] : legacy ? [legacy as Source] : [])
  return list.map(s => tr(SOURCES.find(x => x.id === s)?.label ?? s)).join(' + ') || '—'
}

// Mobile browsers don't support system-audio or screen capture (`getDisplayMedia`),
// so only the microphone can be recorded there.
function isMobileBrowser(): boolean {
  if (typeof navigator === 'undefined') return false
  const uaData = (navigator as Navigator & { userAgentData?: { mobile?: boolean } }).userAgentData
  if (uaData && typeof uaData.mobile === 'boolean') return uaData.mobile
  return /Android|iPhone|iPad|iPod|IEMobile|BlackBerry|Opera Mini|Mobile|Silk/i.test(navigator.userAgent)
}

// Screen *video* capture works wherever getDisplayMedia exists (incl. Firefox).
function screenSupported(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getDisplayMedia === 'function'
}

// Webcam capture needs getUserMedia — available in every modern desktop browser.
function webcamSupported(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getUserMedia === 'function'
}

// Capturing system/tab *audio* via getDisplayMedia is a Chromium-only capability —
// Firefox and Safari ignore the audio constraint (there's no "Share audio" option
// in their picker), so no track ever comes back. `userAgentData` is Chromium-only,
// which is a reliable positive signal for the browsers that support this.
function systemAudioSupported(): boolean {
  return screenSupported() && 'userAgentData' in navigator
}

function fmtTime(sec: number): string {
  const s = Math.floor(sec)
  const m = Math.floor(s / 60)
  return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

/**
 * Ask the browser not to evict this site's storage under pressure — recordings
 * kept "on this device" live in IndexedDB, which is otherwise best-effort and
 * can be cleared without asking. Chrome decides silently (no prompt); Firefox
 * may show its own permission prompt, once. Asked only after a recording has
 * actually been kept, so nobody is asked on a first visit.
 */
function keepStorageIfAllowed(): void {
  try {
    void navigator.storage?.persist?.().catch(() => {})
  } catch {
    // Not supported here — storage stays best-effort.
  }
}

function uid(): string {
  return `${Date.now().toString(36)}-${Math.floor(performance.now()).toString(36)}`
}

function defaultName(t: ReturnType<typeof useT>['t'], locale?: string, when = new Date()): string {
  return t('Recording {when}', { when: when.toLocaleString(locale) })
}

/** A recording's name as a file name: only what a file system refuses is
 *  replaced, so accents and other alphabets survive. */
function fileStem(name: string): string {
  return name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').replace(/\s+/g, '_').replace(/^\.+/, '') || 'recording'
}

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

// A small equalizer-style visualisation shown while recording. A travelling sine
// wave gives constant motion (so it dances even in silence, as requested), and the
// live mic/system level scales the bar heights — approximate, not a real spectrum.
function Visualizer({ level, active }: { level: number; active: boolean }) {
  const [, tick] = useState(0)
  useEffect(() => {
    if (!active) return
    let raf = 0
    const loop = () => { tick(n => (n + 1) % 1_000_000); raf = requestAnimationFrame(loop) }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [active])

  const bars = 28
  const t = performance.now() / 1000
  const colour = level > 0.8 ? '#dc2626' : level > 0.5 ? '#f59e0b' : '#f97316'
  // The resting bars are chrome (the visualiser is never recorded), so they
  // follow the theme; light keeps its original slate-300 exactly.
  const dark = useThemeStore((s) => s.effective) === 'dark'
  return (
    <div className="mt-4 flex items-center justify-center gap-[3px] h-10" aria-hidden="true">
      {Array.from({ length: bars }).map((_, i) => {
        const wobble = Math.sin(t * 5 + i * 0.5) * 0.5 + 0.5
        const h = active ? Math.min(1, 0.14 + 0.3 * wobble + level * 0.75) : 0.06
        return (
          <div
            key={i}
            className="w-1 rounded-full"
            style={{
              height: `${h * 100}%`,
              background: active ? colour : dark ? '#475569' : '#cbd5e1',
              transition: 'height 90ms linear',
            }}
          />
        )
      })}
    </div>
  )
}

export default function RecorderStudio({ onBusyChange }: {
  /** True while a recording is starting, counting down, running or paused —
      App withholds its Reset to defaults then, as Compress/Converter do. */
  onBusyChange?: (busy: boolean) => void
} = {}) {
  const { t, tr, locale } = useT()
  const [isMobile] = useState(isMobileBrowser)
  const [canSystemAudio] = useState(systemAudioSupported)
  const [canScreen] = useState(screenSupported)
  const [canWebcam] = useState(webcamSupported)
  // Which cards to show, and why any are unavailable in this browser.
  const sourceOptions = (isMobile ? SOURCES.filter(s => s.id === 'mic') : SOURCES).map(s => {
    if (s.id === 'system' && !canSystemAudio) return { ...s, disabled: true, note: 'Chrome or Edge only' }
    if (s.id === 'screen' && !canScreen) return { ...s, disabled: true, note: 'Not supported here' }
    if (s.id === 'webcam' && !canWebcam) return { ...s, disabled: true, note: 'Not supported here' }
    return { ...s, disabled: false as boolean, note: undefined as string | undefined }
  })
  const [sources, setSources] = useState<Source[]>([])
  const [mics, setMics] = useState<MediaDeviceInfo[]>([])
  const [micId, setMicId] = useState<string>('')
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([])
  const [camId, setCamId] = useState<string>('')
  const [pipPosition, setPipPosition] = useState<PipPosition>(() => loadOverlayPrefs().position)
  const [pipSize, setPipSize] = useState<PipSize>(() => loadOverlayPrefs().size)
  const [pipShape, setPipShape] = useState<PipShape>(() => loadOverlayPrefs().shape)
  // Free drag placement (normalized centre). null → use the corner `pipPosition`.
  const [pipX, setPipX] = useState<number | null>(() => loadOverlayPrefs().x)
  const [pipY, setPipY] = useState<number | null>(() => loadOverlayPrefs().y)
  // Live camera stream for the pre-recording placement preview. Nothing turns on
  // until the user presses Preview — ticking Webcam no longer auto-starts it.
  const [previewStream, setPreviewStream] = useState<MediaStream | null>(null)
  // A frozen still of the user's real screen, used as the placement backdrop.
  const [screenShot, setScreenShot] = useState<string | null>(null)
  // True once the user has run the Preview at least once for the current source
  // selection — a visual (screen/webcam) recording is gated behind this.
  const [hasPreviewed, setHasPreviewed] = useState(false)
  // Preview is acquiring the camera / grabbing the screen still.
  const [previewing, setPreviewing] = useState(false)
  const [surface, setSurface] = useState<'monitor' | 'window' | 'browser'>('monitor')
  // Pre-record countdown — Off / 3 / 5 / 10s (0 = Off); the beep can be muted. Persisted on this device.
  const [countdownMuted, setCountdownMuted] = useState(() => loadCountdownPrefs().muted)
  const [countdownSeconds, setCountdownSeconds] = useState(() => loadCountdownPrefs().seconds)
  // Seconds remaining while the pre-record countdown is playing (null otherwise).
  const [countdownLeft, setCountdownLeft] = useState<number | null>(null)
  // Between the Start click and the recorder actually running (picker + countdown).
  const [starting, setStarting] = useState(false)
  // Null until typed in, so the default follows the language.
  const [typedName, setName] = useState<string | null>(null)
  const [namedAt, setNamedAt] = useState(() => new Date())
  const name = typedName ?? defaultName(t, locale, namedAt)
  const [status, setStatus] = useState<Status>('idle')
  const [level, setLevel] = useState(0)
  const [elapsed, setElapsed] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [warning, setWarning] = useState<string | null>(null)
  const [current, setCurrent] = useState<StoredRecording | null>(null)
  const [currentUrl, setCurrentUrl] = useState<string | null>(null)
  // Live level + playing flag sourced from the result player, so the studio
  // visualiser dances during playback too (not just while recording).
  const [playbackLevel, setPlaybackLevel] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [recents, setRecents] = useState<StoredRecording[]>([])
  const [busyFormat, setBusyFormat] = useState<string | null>(null)
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameDraft, setRenameDraft] = useState('')
  // The saved-recordings list is collapsed by default — it grows without bound
  // and pushes the recorder itself off-screen, which is the thing people come
  // here to use.
  const [recentsOpen, setRecentsOpen] = useState(false)
  // Two-step guard on Delete all: the blobs are local-only, so there is nothing
  // to restore them from.
  const [confirmingClearAll, setConfirmingClearAll] = useState(false)
  // The recording just deleted, held until the next delete so it can be undone.
  const [deleted, setDeleted] = useState<StoredRecording | null>(null)
  // The part of the take to keep when exporting sound; null = all of it.
  const [trim, setTrim] = useState<Clip | null>(null)
  useEffect(() => { setTrim(null) }, [current?.id])

  const recorderRef = useRef<AudioRecorder | null>(null)
  const backupRef = useRef<TakeBackup | null>(null)
  // Takes this tab was cut off in the middle of (lib/takeBackup.ts), newest first.
  const [unfinished, setUnfinished] = useState<UnfinishedTake[]>([])
  useEffect(() => { void findUnfinished().then(setUnfinished) }, [])
  const tickRef = useRef<number | null>(null)
  const previewRef = useRef<HTMLVideoElement | null>(null)
  const previewStreamRef = useRef<MediaStream | null>(null)

  // The overlay config sent to the recorder — corner preset plus shape, and any
  // dragged free position (which overrides the corner).
  const overlayConfig = useCallback((): WebcamOverlay => ({
    position: pipPosition,
    size: pipSize,
    shape: pipShape,
    x: pipX ?? undefined,
    y: pipY ?? undefined,
  }), [pipPosition, pipSize, pipShape, pipX, pipY])

  const stopPreviewStream = useCallback(() => {
    if (previewStreamRef.current) {
      previewStreamRef.current.getTracks().forEach(t => t.stop())
      previewStreamRef.current = null
    }
    setPreviewStream(null)
  }, [])

  const refreshMics = useCallback(async () => {
    try { setMics(await listMicrophones()) } catch { /* ignore */ }
  }, [])

  const refreshCameras = useCallback(async () => {
    try { setCameras(await listCameras()) } catch { /* ignore */ }
  }, [])

  const refreshRecents = useCallback(async () => {
    try { setRecents(await listRecordings()) } catch { /* ignore */ }
  }, [])

  useEffect(() => { void refreshMics(); void refreshCameras(); void refreshRecents() }, [refreshMics, refreshCameras, refreshRecents])

  // Closing or reloading the tab ends the take, and only a copy a second or two
  // short is offered back (lib/takeBackup.ts). Ask first while anything is being captured,
  // and keep the screen on: a device going to sleep can end the take. That
  // covers the countdown and a pause too, when the sources are still open.
  const capturing = status === 'recording' || status === 'paused' || starting
  useLeaveWarning(capturing)
  useKeepAwake(capturing)

  // Revoke the playback URL when it changes / unmounts.
  useEffect(() => () => { if (currentUrl) URL.revokeObjectURL(currentUrl) }, [currentUrl])

  // Live self-view: mirror the recorded video (screen + PiP, or the camera) into
  // the preview element while recording, and detach it otherwise.
  useEffect(() => {
    const el = previewRef.current
    if (!el) return
    const stream = (status === 'recording' || status === 'paused')
      ? recorderRef.current?.previewStream ?? null
      : null
    if (el.srcObject !== stream) el.srcObject = stream
  }, [status])

  // Push webcam overlay changes (position, drag, size, shape) to the running
  // compositor so the PiP updates live while recording.
  useEffect(() => {
    if (status === 'recording' || status === 'paused') {
      recorderRef.current?.setWebcamOverlay(overlayConfig())
    }
  }, [overlayConfig, status])

  // Remember the overlay layout on this device.
  useEffect(() => {
    try {
      localStorage.setItem(
        OVERLAY_PREFS_KEY,
        JSON.stringify({ position: pipPosition, size: pipSize, shape: pipShape, x: pipX, y: pipY }),
      )
    } catch { /* storage disabled — the layout just won't persist */ }
  }, [pipPosition, pipSize, pipShape, pipX, pipY])

  // Remember the countdown choice on this device — but only once the user has
  // actually changed it. Writing on mount is what made v1 of this key useless:
  // it stored the default for everybody, so nothing distinguished "left it alone"
  // from "turned it off", and the stored value outranked any later change of
  // default. Skipping the first run keeps a stored value meaning a real choice.
  // Compare against the values we started with rather than counting renders —
  // StrictMode double-invokes effects, and a "skip the first run" counter would
  // let the second invocation write the default straight back.
  const countdownPrefsAtLoad = useRef(loadCountdownPrefs())
  useEffect(() => {
    const initial = countdownPrefsAtLoad.current
    if (countdownMuted === initial.muted && countdownSeconds === initial.seconds) return
    saveCountdownPrefs({ muted: countdownMuted, seconds: countdownSeconds })
  }, [countdownMuted, countdownSeconds])

  // Reset to defaults (see resetRecorderPrefs): the keys are already gone, so put
  // the live controls back to the defaults. Re-baseline the countdown's
  // "at load" values first, so the persist effect above doesn't read the reset
  // as a choice and write the default straight back as a stored preference.
  useEffect(() => {
    const onReset = () => {
      countdownPrefsAtLoad.current = DEFAULT_COUNTDOWN_PREFS
      setCountdownMuted(DEFAULT_COUNTDOWN_PREFS.muted)
      setCountdownSeconds(DEFAULT_COUNTDOWN_PREFS.seconds)
      setPipPosition(DEFAULT_OVERLAY_PREFS.position)
      setPipSize(DEFAULT_OVERLAY_PREFS.size)
      setPipShape(DEFAULT_OVERLAY_PREFS.shape)
      setPipX(DEFAULT_OVERLAY_PREFS.x)
      setPipY(DEFAULT_OVERLAY_PREFS.y)
    }
    window.addEventListener(RESET_PREFS_EVENT, onReset)
    return () => window.removeEventListener(RESET_PREFS_EVENT, onReset)
  }, [])

  // Nothing turns on until the user presses Preview. Whenever the selected
  // sources (or the chosen camera) change, drop any live preview and re-arm the
  // "must preview first" gate so what's shown always matches the new selection.
  const sourceKey = sources.join(',')
  useEffect(() => {
    stopPreviewStream()
    setScreenShot(null)
    setHasPreviewed(false)
  }, [sourceKey, camId, stopPreviewStream])

  const stopTick = () => {
    if (tickRef.current !== null) { window.clearInterval(tickRef.current); tickRef.current = null }
  }

  const startTick = () => {
    stopTick()
    tickRef.current = window.setInterval(() => {
      setElapsed(recorderRef.current?.elapsedSec() ?? 0)
    }, 200)
  }

  function toggleSource(id: Source) {
    setSources(prev => (prev.includes(id) ? prev.filter(s => s !== id) : [...prev, id]))
  }

  // Grab a SINGLE still frame of the user's screen to use as the placement
  // backdrop, then stop the capture immediately. A one-shot still (rather than a
  // live feed) is what avoids the infinite mirror-tunnel you'd get from showing a
  // live view of the very screen you're sharing. The real screen is picked again
  // for the actual recording — this is only for positioning the overlay. Returns
  // true when a still was captured, false when the picker was declined/cancelled
  // or the grab failed (so the caller can keep the recording gated).
  async function grabScreenshot(): Promise<boolean> {
    let stream: MediaStream | null = null
    const video = document.createElement('video')
    // A <video> only delivers frames when it's in the document (a fully detached
    // element never fires loadeddata / paints), so park it off-screen like the
    // compositor does, then remove it when we're done.
    video.muted = true
    video.playsInline = true
    video.style.cssText = 'position:fixed;left:-9999px;top:0;width:2px;height:2px;opacity:0;pointer-events:none'
    document.body.appendChild(video)
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false })
      video.srcObject = stream
      void video.play().catch(() => {})
      // Wait for a decoded frame, with a hard timeout so we can never hang.
      await new Promise<void>(res => {
        let done = false
        const finish = () => { if (!done) { done = true; res() } }
        if (video.readyState >= 2 && video.videoWidth > 0) return finish()
        video.onloadeddata = finish
        window.setTimeout(finish, 2500)
      })
      // A short settle so a frame is actually painted. A plain timer (not
      // requestAnimationFrame, which a backgrounded tab throttles indefinitely)
      // keeps the grab from ever hanging.
      await new Promise<void>(res => window.setTimeout(res, 80))
      const canvas = document.createElement('canvas')
      canvas.width = video.videoWidth || 1280
      canvas.height = video.videoHeight || 720
      canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height)
      setScreenShot(canvas.toDataURL('image/jpeg', 0.85))
      return true
    } catch (err) {
      const nm = (err as Error).name
      // Surface the decline clearly (recording stays gated) rather than staying silent.
      setError(
        nm === 'NotAllowedError' || nm === 'AbortError'
          ? 'Screen preview cancelled — choose a screen, window or tab to preview before recording.'
          : (err as Error).message || 'Could not capture the screen for the preview.',
      )
      return false
    } finally {
      stream?.getTracks().forEach(t => t.stop())
      video.srcObject = null
      video.remove()
    }
  }

  // Start the live camera feed for the placement preview. Returns true on
  // success, false when the camera is blocked/unavailable (recording stays gated).
  async function startPreviewCamera(): Promise<boolean> {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: camId ? { deviceId: { exact: camId } } : true,
        audio: false,
      })
      // Replace any prior preview stream (e.g. a re-preview or camera switch).
      if (previewStreamRef.current && previewStreamRef.current !== stream) {
        previewStreamRef.current.getTracks().forEach(t => t.stop())
      }
      previewStreamRef.current = stream
      setPreviewStream(stream)
      void refreshCameras() // camera labels resolve once permission is granted
      return true
    } catch {
      setError('Camera access was blocked — allow the camera to preview, then start recording.')
      return false
    }
  }

  // One Preview action that lights up whatever's ticked: a frozen still of the
  // screen (for the PiP backdrop / to confirm what will be captured) and/or the
  // live camera. Screen is grabbed first, while the Preview-click user activation
  // is still fresh (getDisplayMedia needs it). Only flips the "has previewed" gate
  // when every requested source previewed successfully.
  async function handlePreview() {
    if (previewing) return
    setError(null)
    setWarning(null)
    setPreviewing(true)
    try {
      let ok = true
      if (sources.includes('screen') && canScreen) {
        ok = await grabScreenshot()
      }
      if (ok && usesWebcam && canWebcam) {
        ok = await startPreviewCamera()
      }
      if (ok) setHasPreviewed(true)
    } finally {
      setPreviewing(false)
    }
  }

  // Tear down the preview and re-arm the gate (the "Clear" affordance).
  function clearPreview() {
    stopPreviewStream()
    setScreenShot(null)
    setHasPreviewed(false)
  }

  async function handleStart() {
    setError(null)
    setWarning(null)
    if (sources.length === 0) { setError('Choose at least one source to record.'); return }
    // A screen/webcam recording must be previewed at least once first.
    if (usesVisual && !hasPreviewed) {
      setError('Press Preview first to check your camera / screen, then start recording.')
      return
    }
    // Release the placement-preview camera so the recorder can claim it cleanly.
    stopPreviewStream()
    setStarting(true)
    const rec = new AudioRecorder()
    recorderRef.current = rec
    const backup = new TakeBackup({ name: name.trim() || defaultName(t, locale), sources })
    try {
      const started = await rec.start({
        sources,
        deviceId: micId || undefined,
        webcamDeviceId: camId || undefined,
        webcam: sources.includes('webcam') ? overlayConfig() : undefined,
        displaySurface: sources.includes('screen') ? surface : undefined,
        countdownSeconds,
        countdownMuted,
        onCountdownTick: n => setCountdownLeft(n > 0 ? n : null),
        onChunk: backup.add,
        onLevel: setLevel,
        onWarning: setWarning,
        onEnded: () => { if (recorderRef.current) void handleStop() },
      })
      if (!started) {
        // The share was ended during the countdown: back to ready, nothing saved.
        recorderRef.current = null
        void backup.end()
        setWarning(null)
        return
      }
      backupRef.current = backup
      setStatus('recording')
      setElapsed(0)
      startTick()
      void refreshMics()    // labels resolve once mic permission is granted
      void refreshCameras() // ditto for camera labels
    } catch (err) {
      recorderRef.current = null
      void backup.end()
      const msg = (err as Error).message || 'Could not start recording.'
      setError(
        (err as Error).name === 'NotAllowedError'
          ? 'Permission denied. Allow microphone / screen access and try again.'
          : msg,
      )
    } finally {
      setStarting(false)
      setCountdownLeft(null)
    }
  }

  function handlePause() { recorderRef.current?.pause(); setStatus('paused'); stopTick() }
  function handleResume() { recorderRef.current?.resume(); setStatus('recording'); startTick() }

  async function handleStop() {
    const rec = recorderRef.current
    if (!rec) return
    recorderRef.current = null // claim it so a concurrent onEnded/Stop can't double-run
    const backup = backupRef.current
    backupRef.current = null
    stopTick()
    setLevel(0)
    try {
      const result = await rec.stop()
      const stored: StoredRecording = {
        id: uid(),
        name: name.trim() || defaultName(t, locale),
        createdAt: Date.now(),
        durationSec: result.durationSec,
        mimeType: result.mimeType,
        sources,
        hasVideo: result.hasVideo,
        blob: result.blob,
      }
      setCurrent(stored)
      setCurrentUrl(URL.createObjectURL(stored.blob))
      setStatus('done')
      // Keeping a copy on the device is separate from the take itself. A long
      // screen recording can be bigger than the browser will store; that used
      // to land in the catch below, which set the page back to idle and hid a
      // finished recording that was still in memory and downloadable.
      try {
        // The copy kept while recording is the same size again, so if there
        // was no room for both, it makes way.
        await saveRecording(stored).catch(async () => { await backup?.end(); await saveRecording(stored) })
        void backup?.end()
        void refreshRecents()
        keepStorageIfAllowed()
      } catch {
        setWarning('This recording is too big to keep on this device, so it won’t be in your list. Download it now, before you start another.')
      }
    } catch (err) {
      setError((err as Error).message || 'Could not finish the recording.')
      setStatus('idle')
    }
  }

  // Put back what there is of a take that was cut off. It joins the list as any
  // finished recording does; its copy goes only once that has worked.
  async function handleRestore(take: UnfinishedTake) {
    setError(null)
    setWarning(null)
    try {
      const blob = await readUnfinished(take)
      setUnfinished(list => list.filter(x => x.id !== take.id))
      if (!blob) return
      const stored: StoredRecording = {
        id: uid(), name: take.name, createdAt: take.startedAt, durationSec: take.durationSec,
        mimeType: take.mimeType, sources: take.sources, hasVideo: take.hasVideo, blob,
      }
      setSources(take.sources)
      setCurrent(stored)
      setCurrentUrl(URL.createObjectURL(blob))
      setElapsed(take.durationSec)
      setStatus('done')
      try {
        await saveRecording(stored)
        await discardUnfinished(take)
        void refreshRecents()
        keepStorageIfAllowed()
      } catch {
        setWarning('There isn’t room to keep this recording in your list. Download it now, before you start another.')
      }
    } catch (err) {
      setError((err as Error).message || 'Could not restore the recording.')
    }
  }

  function handleDiscard(take: UnfinishedTake) {
    setUnfinished(list => list.filter(x => x.id !== take.id))
    void discardUnfinished(take)
  }

  function handleNew() {
    setCurrent(null)
    if (currentUrl) URL.revokeObjectURL(currentUrl)
    setCurrentUrl(null)
    setElapsed(0)
    setWarning(null)
    setName(null)
    setNamedAt(new Date()) // fresh default for the next take
    setStatus('idle')
  }

  function startRename(rec: StoredRecording) { setRenamingId(rec.id); setRenameDraft(rec.name) }
  function cancelRename() { setRenamingId(null); setRenameDraft('') }

  async function saveRename(rec: StoredRecording) {
    const updated = { ...rec, name: renameDraft.trim() || rec.name }
    setRenamingId(null)
    setRenameDraft('')
    await saveRecording(updated)
    if (current?.id === rec.id) setCurrent(updated)
    void refreshRecents()
  }

  // Screen recordings are already in their final container (MP4/WebM) — just save
  // the blob with the right extension; there's no audio-only transcode for video.
  function handleDownloadNative(rec: StoredRecording) {
    download(rec.blob, `${fileStem(rec.name)}.${nativeExt(rec)}`)
  }

  /** Hand an MP4 take to Universal Video and go there to edit it. */
  async function handleSendToVideo(rec: StoredRecording) {
    try {
      await leaveForVideo(`${fileStem(rec.name)}.mp4`, rec.blob)
      window.location.assign('/video/?from=recorder')
    } catch {
      setError('There isn’t room to pass that recording to Universal Video. Download it and open it there.')
    }
  }

  async function handleDownload(rec: StoredRecording, format: ExportFormat, clip?: Clip) {
    const key = `${rec.id}:${format}`
    setBusyFormat(key)
    try {
      const blob = await toFormat(rec.blob, format, clip)
      download(blob, `${fileStem(rec.name)}.${FORMAT_META[format].ext}`)
    } catch (err) {
      setError(t('Could not export {format}: {reason}', { format: FORMAT_META[format].label, reason: tr((err as Error).message) }))
    } finally {
      setBusyFormat(null)
    }
  }

  async function handleDelete(rec: StoredRecording) {
    await deleteRecording(rec.id)
    setDeleted(rec)
    void refreshRecents()
    if (current?.id === rec.id) handleNew()
  }

  async function handleUndoDelete() {
    if (!deleted) return
    try {
      await saveRecording(deleted)
      setDeleted(null)
      void refreshRecents()
    } catch {
      setError('There isn’t room to put that recording back.')
    }
  }

  /** Load a saved recording into the result box, to play, trim and download. */
  function handleOpen(rec: StoredRecording) {
    if (busy) return
    if (currentUrl) URL.revokeObjectURL(currentUrl)
    setError(null)
    setWarning(null)
    setCurrent(rec)
    setCurrentUrl(URL.createObjectURL(rec.blob))
    setElapsed(rec.durationSec)
    setStatus('done')
  }

  async function handleDeleteAll() {
    await clearRecordings()
    setDeleted(null)
    unfinished.forEach(handleDiscard)
    setConfirmingClearAll(false)
    setRenamingId(null) // the row being renamed no longer exists
    void refreshRecents()
    // The loaded take is one of the rows we just dropped, so clear the player
    // too — otherwise it keeps playing a recording that is no longer saved.
    if (current) handleNew()
  }

  const recording = status === 'recording'
  const paused = status === 'paused'
  const live = recording || paused
  // Tell App when a take is under way, so Reset to defaults can't move the
  // webcam overlay mid-recording (the compositor would pick it up live).
  const busy = live || starting || countdownLeft !== null
  useEffect(() => { onBusyChange?.(busy) }, [busy, onBusyChange])
  const needsMic = sources.includes('mic')
  const usesDisplay = sources.includes('system') || sources.includes('screen')
  const usesWebcam = sources.includes('webcam')
  const webcamPip = usesWebcam && sources.includes('screen') // camera as a PiP overlay
  // A "visual" recording (screen and/or webcam) must be previewed before it can
  // start; audio-only (mic / system) starts straight away.
  const usesVisual = sources.includes('screen') || usesWebcam
  const startBlockedByPreview = usesVisual && !hasPreviewed
  const showPreview = live && usesVisual

  return (
    <div className={`${CONTAINER} py-8 lg:py-12`}>
      <header className="mb-7 text-center">
        <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          {t('Record audio & screen that')}{' '}
          <span className="block text-orange-600 dark:text-orange-400">{t('stays on your device.')}</span>
        </h1>
        <p className="mt-3 text-slate-600 max-w-xl mx-auto dark:text-slate-300">
          {t('Capture your microphone, your system audio, your screen and your webcam: pick any combination, then save it. Recordings are kept in this browser, on this device; nothing is uploaded.')}
        </p>
      </header>

      {unfinished[0] && !busy && (
        <div role="status" className="mb-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
          <span>
            {t('There’s an unfinished recording from {when} ({length}).', { when: new Date(unfinished[0].startedAt).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' }), length: fmtTime(unfinished[0].durationSec) })}
          </span>
          <span className="flex shrink-0 gap-1">
            <button type="button" className="u-btn" onClick={() => void handleRestore(unfinished[0])}>{t('Restore')}</button>
            <button type="button" className="u-btn u-btn--quiet" onClick={() => handleDiscard(unfinished[0])}>{t('Discard')}</button>
          </span>
        </div>
      )}

      {/* The first action, asked in the user's words (2026-10-05, first-run
          pass): four unticked cards and no Record button used to leave a
          newcomer guessing that ticking a card is how you begin — the
          transport only appears once a source is chosen. */}
      <h2 className="mb-3 text-base font-semibold text-slate-900 dark:text-slate-100">
        {t('What do you want to record?')}
      </h2>

      {/* Source picker — pick any combination */}
      <section className={`grid grid-cols-1 gap-3 mb-2 ${isMobile ? '' : 'sm:grid-cols-2 lg:grid-cols-4'}`}>
        {sourceOptions.map(s => {
          const active = sources.includes(s.id) && !s.disabled
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => !live && !s.disabled && toggleSource(s.id)}
              disabled={live || s.disabled}
              role="checkbox"
              aria-checked={active}
              title={s.disabled && s.note ? tr(s.note) : undefined}
              className={[
                'relative text-left rounded-xl border p-4 transition-colors disabled:cursor-not-allowed',
                s.disabled ? 'opacity-50' : 'disabled:opacity-60',
                active
                  ? 'border-orange-500 bg-orange-50/60 ring-1 ring-orange-500/30 dark:bg-orange-950/40'
                  : 'border-slate-200 bg-white hover:border-orange-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-orange-700',
              ].join(' ')}
            >
              <span
                className={[
                  'absolute top-3 right-3 flex h-5 w-5 items-center justify-center rounded border text-[11px] font-bold',
                  active ? 'border-orange-500 bg-orange-700 text-white' : 'border-slate-300 text-transparent dark:border-slate-600',
                ].join(' ')}
                aria-hidden="true"
              >
                ✓
              </span>
              <div className="text-2xl">{s.icon}</div>
              <div className="mt-1 font-semibold text-slate-900 dark:text-slate-100">{tr(s.label)}</div>
              <div className="text-xs text-slate-500 dark:text-slate-400">{tr(s.blurb)}</div>
              {s.disabled && s.note && (
                <div className="mt-1 text-[11px] font-medium text-amber-600 dark:text-amber-400">{tr(s.note)}</div>
              )}
            </button>
          )
        })}
      </section>

      {/* Per-source choosers — each sits directly under its card (mic → col 1,
          system → col 2, screen → col 3, webcam camera → col 4), matching the grid. */}
      {(needsMic || sources.includes('system') || (sources.includes('screen') && canScreen) || (usesWebcam && canWebcam)) && (
        <div className={`grid gap-3 mb-2 ${isMobile ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4'}`}>
          {needsMic && (
            <select
              aria-label={t('Microphone')}
              value={micId}
              onChange={e => setMicId(e.target.value)}
              disabled={live}
              className="lg:col-start-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:border-orange-500 focus:outline-none focus:ring-1 focus:ring-orange-500 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              <option value="">{t('Default microphone')}</option>
              {mics.map((m, i) => (
                <option key={m.deviceId || i} value={m.deviceId}>
                  {m.label || t('Microphone {n}', { n: i + 1 })}
                </option>
              ))}
            </select>
          )}
          {sources.includes('system') && (
            // System audio has no sub-choice — it's always everything playing on
            // the device. This matches the dropdowns' style but only ever reads
            // "All audio" (one option, nothing else to pick).
            <select
              aria-label={t('System audio')}
              value="all"
              onChange={() => {}}
              disabled={live}
              title={t('System audio captures all sound playing on this device')}
              className="lg:col-start-2 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:border-orange-500 focus:outline-none focus:ring-1 focus:ring-orange-500 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              <option value="all">{t('All audio')}</option>
            </select>
          )}
          {sources.includes('screen') && canScreen && (
            <select
              aria-label={t('Screen type')}
              value={surface}
              onChange={e => setSurface(e.target.value as 'monitor' | 'window' | 'browser')}
              disabled={live}
              title={t('Which surface the share picker opens on (Chrome: you still confirm)')}
              className="lg:col-start-3 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:border-orange-500 focus:outline-none focus:ring-1 focus:ring-orange-500 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              <option value="monitor">{t('Entire screen')}</option>
              <option value="window">{t('A window')}</option>
              <option value="browser">{t('A browser tab')}</option>
            </select>
          )}
          {usesWebcam && canWebcam && (
            <select
              aria-label={t('Camera')}
              value={camId}
              onChange={e => setCamId(e.target.value)}
              disabled={live}
              title={t('Which camera to use for the webcam overlay')}
              className="lg:col-start-4 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:border-orange-500 focus:outline-none focus:ring-1 focus:ring-orange-500 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              <option value="">{t('Default camera')}</option>
              {cameras.map((c, i) => (
                <option key={c.deviceId || i} value={c.deviceId}>
                  {c.label || t('Camera {n}', { n: i + 1 })}
                </option>
              ))}
            </select>
          )}
        </div>
      )}

      {/* Webcam overlay controls — a live drag-to-place preview plus the shape,
          position and size. All can be changed live while recording. */}
      {/* Framing the camera before (and while) it records: the suite's
          Viewfinder box (BRANDING.md → Boxes, D). All four corners stay muted
          until something is in frame (a preview, or the take itself). */}
      {usesWebcam && canWebcam && (
        <div className={`u-box u-box--frame ${hasPreviewed || live ? '' : 'u-box--empty'} mb-2 rounded-lg bg-white p-4 text-left dark:bg-slate-900`}>
          {!live && (
            <>
              <OverlayDesigner
                stream={previewStream}
                backdrop={webcamPip ? screenShot : null}
                shape={pipShape}
                size={pipSize}
                position={pipPosition}
                x={pipX}
                y={pipY}
                isPip={webcamPip}
                onDrag={(nx, ny) => { setPipX(nx); setPipY(ny) }}
              />
              <div className="mb-3 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => void handlePreview()}
                  disabled={previewing}
                  className="u-btn disabled:cursor-wait"
                >
                  {previewing ? t('Starting preview…') : hasPreviewed ? t('↻ Refresh preview') : t('▶ Preview')}
                </button>
                {hasPreviewed && (
                  <button
                    type="button"
                    onClick={clearPreview}
                    className="text-xs text-slate-500 underline-offset-2 hover:text-slate-700 hover:underline dark:text-slate-400 dark:hover:text-slate-200"
                  >
                    {t('Clear')}
                  </button>
                )}
                <span className="text-[11px] text-slate-400">
                  {webcamPip
                    ? t('Turns on your camera and grabs a still of your screen: a one-shot frame, no live mirror-tunnel.')
                    : t('Turns on your camera so you can frame it before recording.')}
                </span>
              </div>
            </>
          )}
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            {/* min-w-0 / max-w-full: on a phone the four corners are wider than
                the screen, so the tray scrolls sideways instead of the page. */}
            <div className="flex min-w-0 max-w-full items-center gap-2">
              <span className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">{t('Overlay position')}</span>
              <div className="u-tabs min-w-0">
                {PIP_POSITIONS.map(p => (
                  <button
                    key={p.id}
                    type="button"
                    // A corner preset clears any dragged position so the preset
                    // takes over again.
                    onClick={() => { setPipPosition(p.id); setPipX(null); setPipY(null) }}
                    aria-pressed={pipPosition === p.id && pipX === null}
                    className="u-tab"
                  >
                    {tr(p.label)}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">{t('Size')}</span>
              <div className="u-tabs">
                {PIP_SIZES.map(sz => (
                  <button
                    key={sz.id}
                    type="button"
                    onClick={() => setPipSize(sz.id)}
                    aria-pressed={pipSize === sz.id}
                    className="u-tab"
                  >
                    {tr(sz.label)}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">{t('Shape')}</span>
              <div className="u-tabs">
                {PIP_SHAPES.map(sh => (
                  <button
                    key={sh.id}
                    type="button"
                    onClick={() => setPipShape(sh.id)}
                    aria-pressed={pipShape === sh.id}
                    className="u-tab"
                  >
                    {tr(sh.label)}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
            {webcamPip
              ? t('Drag the camera in the preview to place it anywhere; shape, position and size can all be changed while recording too.')
              : t('Add Screen to overlay the camera as a picture-in-picture; otherwise the webcam records full-frame.')}
          </p>
        </div>
      )}

      {/* Screen-only preview — confirm which screen/window will be captured
          (a frozen still, grabbed on demand) and satisfy the preview gate. */}
      {/* A Viewfinder box (Boxes D): muted until a still of the screen is in
          frame, then its leading corner lights. */}
      {!live && sources.includes('screen') && canScreen && !usesWebcam && (
        <div className={`u-box u-box--frame ${screenShot ? '' : 'u-box--empty'} mb-2 rounded-lg bg-white p-4 text-left dark:bg-slate-900`}>
          <div
            className="relative mb-3 w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-900 dark:border-slate-700"
            style={{ aspectRatio: '16 / 9' }}
          >
            {screenShot ? (
              <img src={screenShot} alt={t('Your screen')} className="absolute inset-0 h-full w-full object-contain" />
            ) : (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <span className="text-xs font-medium uppercase tracking-wide text-white/25">
                  {t('Press Preview to check your screen')}
                </span>
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => void handlePreview()}
              disabled={previewing}
              className="u-btn disabled:cursor-wait"
            >
              {previewing ? t('Starting preview…') : hasPreviewed ? t('↻ Refresh preview') : t('▶ Preview')}
            </button>
            {hasPreviewed && (
              <button
                type="button"
                onClick={clearPreview}
                className="text-xs text-slate-500 underline-offset-2 hover:text-slate-700 hover:underline dark:text-slate-400 dark:hover:text-slate-200"
              >
                {t('Clear')}
              </button>
            )}
            <span className="text-[11px] text-slate-400">
              {t('Grabs a still of your screen so you can confirm what will be captured (no live mirror-tunnel).')}
            </span>
          </div>
        </div>
      )}

      <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">{t('Tip: tick more than one to record them together.')}</p>

      {isMobile && (
        <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">
          {t('On mobile, only microphone recording is available: mobile browsers can’t capture system audio or the screen.')}
        </p>
      )}

      {/* Say the browser's permission prompt is coming BEFORE it appears, and
          what to press — a bare "Allow localhost to use your microphone?" on
          a first visit reads like something going wrong. */}
      {!live && status !== 'done' && (sources.includes('mic') || usesWebcam) && (
        <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">
          {rich(sources.includes('mic') && usesWebcam
            ? t('Your browser will ask to use your microphone and camera: choose **Allow**. They’re only used while you record, and the recording stays on this device.')
            : usesWebcam
              ? t('Your browser will ask to use your camera: choose **Allow**. It’s only used while you record, and the recording stays on this device.')
              : t('Your browser will ask to use your microphone: choose **Allow**. It’s only used while you record, and the recording stays on this device.'))}
        </p>
      )}

      {!isMobile && usesDisplay && (
        <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">
          {t('When the share picker opens, choose a tab, window or screen.')}
          {sources.includes('system') && <> {rich(t('Tick **Share audio** there to include system audio.'))}</>}
          {sources.includes('system') && !sources.includes('screen') && (
            <> {t('Chrome needs you to pick a screen or tab to grant audio: the screen itself isn’t recorded, only the sound.')}</>
          )}
        </p>
      )}

      {!isMobile && usesVisual && (
        <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">
          {rich(t('Press **Preview** to frame everything first; recording stays off until you do. Nothing is captured until then, and it is all put together on your device and never uploaded.'))}
        </p>
      )}

      {/* Transport — hidden entirely until a source is chosen. It is where the
          capturing happens (the live time and level), so it is the suite's
          Viewfinder box (BRANDING.md → Boxes, D), its leading corner lit: a
          source is chosen, so something is in frame. */}
      {sources.length > 0 && (
      <section className="u-box u-box--frame rounded-lg bg-white p-6 dark:bg-slate-900">
        <div className="flex items-center justify-center gap-3">
          <span
            className={[
              'inline-block w-3 h-3 rounded-full',
              recording ? 'bg-red-600 rec-dot' : paused ? 'bg-amber-500' : 'bg-slate-300 dark:bg-slate-600',
            ].join(' ')}
            aria-hidden="true"
          />
          <span className="text-3xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">{fmtTime(elapsed)}</span>
          <span className="text-xs uppercase tracking-wide text-slate-400">
            {recording ? t('Recording') : paused ? t('Paused') : status === 'done' ? t('Stopped') : starting ? t('Starting') : t('Ready')}
          </span>
        </div>

        {countdownLeft != null && (
          <p className="mt-2 text-center text-sm font-semibold text-orange-700 dark:text-orange-400" role="status" aria-live="polite">
            {t('Recording starts in {n}…', { n: countdownLeft })}
          </p>
        )}

        {/* Live self-view while recording video (screen + PiP, or the camera). Kept
            mounted whenever a video source is picked so the effect can bind the
            stream; hidden until there's actually something to show. */}
        <video
          ref={previewRef}
          muted
          playsInline
          autoPlay
          className={`mx-auto mt-4 w-full max-w-md rounded-lg border border-slate-200 bg-black dark:border-slate-700 ${showPreview ? '' : 'hidden'}`}
        />

        {/* Audio visualisation — animated while recording and while playing back. */}
        <Visualizer level={recording ? level : playbackLevel} active={recording || playing} />

        {/* Pre-record countdown — a visual count plus an audible beep run-in after
            the screen picker is confirmed, so the start cue is heard even when the
            user has switched to the app they're demoing. The picker is Off / 3 /
            5 / 10s ("No countdown" = start the moment the picker is confirmed).
            The checkbox only mutes the beep (unticked by default, so the beep
            plays); it is hidden when the countdown is Off — nothing to mute. */}
        {!live && status !== 'done' && (
          <div className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-2">
            <label className="inline-flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
              {t('Countdown')}
              <select
                aria-label={t('Countdown length')}
                value={countdownSeconds}
                onChange={e => setCountdownSeconds(Number(e.target.value))}
                disabled={starting}
                className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm focus:border-orange-500 focus:outline-none focus:ring-1 focus:ring-orange-500 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {COUNTDOWN_CHOICES.map(n => (
                  <option key={n} value={n}>{n === 0 ? t('No countdown') : t('{n} seconds', { n })}</option>
                ))}
              </select>
            </label>
            {countdownSeconds > 0 && (
              <>
                <label className="inline-flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={countdownMuted}
                    onChange={e => setCountdownMuted(e.target.checked)}
                    disabled={starting}
                    className="h-4 w-4 rounded border-slate-300 text-orange-600 focus:ring-orange-500"
                  />
                  {t('Mute the countdown beep')}
                </label>
                <span className="text-[11px] text-slate-400">{t('Beeps play out loud only and are never recorded.')}</span>
              </>
            )}
          </div>
        )}

        <div className={`mt-5 flex flex-wrap items-center gap-3 ${live ? 'justify-center' : ''}`}>
          {!live && status !== 'done' && (
            <>
              <input
                aria-label={t('Recording name')}
                type="text"
                value={name}
                onChange={e => setName(e.target.value)}
                placeholder={defaultName(t, locale)}
                disabled={starting}
                className="flex-1 min-w-[10rem] rounded-lg border border-slate-300 px-3 py-2.5 text-sm bg-white focus:border-orange-500 focus:outline-none focus:ring-1 focus:ring-orange-500 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-400"
              />
              <button
                onClick={handleStart}
                disabled={sources.length === 0 || starting || startBlockedByPreview}
                title={startBlockedByPreview ? t('Press Preview first to check your camera / screen') : undefined}
                className="u-btn u-btn--primary shrink-0"
              >
                <span className="u-btn__key" aria-hidden>●</span>
                {starting ? t('Starting…') : t('Start recording')}
              </button>
            </>
          )}
          {recording && (
            <button onClick={handlePause} className="rounded-lg bg-slate-100 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700">
              {t('❚❚ Pause')}
            </button>
          )}
          {paused && (
            <button onClick={handleResume} className="rounded-lg bg-slate-100 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700">
              {t('▶ Resume')}
            </button>
          )}
          {live && (
            <button onClick={handleStop} className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-700 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-300">
              {t('■ Stop')}
            </button>
          )}
        </div>

        {!live && startBlockedByPreview && !error && (
          <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
            {t('Press Preview first to check your camera / screen, then start recording.')}
          </p>
        )}
        {warning && <p className="mt-4 text-sm text-amber-700 dark:text-amber-400">{tr(warning)}</p>}
        {error && <p className="mt-4 text-sm text-red-700 dark:text-red-400">{tr(error)}</p>}
      </section>
      )}

      {/* Result */}
      {/* The finished take: a record carrying a value, so the suite's Key box
          (BRANDING.md → Boxes, C), its neutral tab saying what it is. */}
      {status === 'done' && current && (
        <section className="u-box u-box--key mt-6 border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <span className="u-box__key">{t('Your recording')}</span>
          <div className="flex items-center justify-between gap-3">
            <h2 className="min-w-0 font-semibold text-slate-900 dark:text-slate-100">
              <span className="break-words">{current.name}</span>
              <span className="font-normal tabular-nums text-slate-500 dark:text-slate-400"> · {fmtTime(current.durationSec)}</span>
            </h2>
            <button
              onClick={handleNew}
              className="u-btn u-btn--primary"
            >
              <span className="u-btn__key" aria-hidden><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg></span>
              {t('New recording')}
            </button>
          </div>
          {currentUrl && (
            <RecordingPlayer
              key={current.id}
              url={currentUrl}
              hasVideo={current.hasVideo}
              onLevel={setPlaybackLevel}
              onPlayingChange={setPlaying}
              clip={trim}
            />
          )}
          {!current.hasVideo && (
            <TrimControl key={current.id} duration={current.durationSec} value={trim} onChange={setTrim} />
          )}
          <div className="mt-4">
            <div className="text-xs uppercase tracking-wide text-slate-500 font-medium mb-1.5 dark:text-slate-400">{t('Download as')}</div>
            <div className="flex flex-wrap gap-2">
              {current.hasVideo ? (
                <>
                <button
                  onClick={() => handleDownloadNative(current)}
                  className="u-btn"
                >
                  <span className="u-btn__key" aria-hidden><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 4v12M7 11l5 5 5-5M5 20h14" /></svg></span>
                  {t('{type} video', { type: nativeExt(current).toUpperCase() })}
                </button>
                {nativeExt(current) === 'mp4' && canSendToVideo() && (
                  <button onClick={() => void handleSendToVideo(current)} className="u-btn">
                    {t('Edit in Universal Video')}
                  </button>
                )}
                </>
              ) : (
                // WebM is the recording as made and can't be cut, so a
                // trimmed take is offered as MP3 or WAV.
                AUDIO_FORMATS.filter(f => !trim || f !== 'webm').map(f => (
                  <button
                    key={f}
                    onClick={() => handleDownload(current, f, trim ?? undefined)}
                    disabled={busyFormat !== null}
                    className="u-btn disabled:cursor-wait"
                    title={tr(FORMAT_META[f].hint)}
                  >
                    <span className="u-btn__key" aria-hidden><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 4v12M7 11l5 5 5-5M5 20h14" /></svg></span>
                    {busyFormat === `${current.id}:${f}` ? t('Encoding…') : FORMAT_META[f].label}
                  </button>
                ))
              )}
            </div>
          </div>
        </section>
      )}

      {deleted && (
        <div role="status" className="mt-6 flex items-center justify-between gap-x-4 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
          <span className="min-w-0 break-words">{t('Deleted “{name}”.', { name: deleted.name })}</span>
          <span className="flex shrink-0 gap-1">
            <button type="button" className="u-btn u-btn--sm" onClick={() => void handleUndoDelete()}>{t('Undo')}</button>
            <button type="button" className="u-btn u-btn--quiet u-btn--sm" aria-label={t('Dismiss')} onClick={() => setDeleted(null)}>×</button>
          </span>
        </div>
      )}

      {/* Recents */}
      {recents.length > 0 && (
        <section className="mt-8">
          <div className="mb-2 flex items-center justify-between gap-3">
            <h2 className="text-xs uppercase tracking-wide text-slate-500 font-medium dark:text-slate-400">
              <button
                type="button"
                onClick={() => setRecentsOpen(o => !o)}
                aria-expanded={recentsOpen}
                aria-controls="recents-list"
                className="inline-flex items-center gap-1.5 uppercase tracking-wide hover:text-slate-700 dark:hover:text-slate-200"
              >
                <span
                  aria-hidden
                  className={`text-[10px] leading-none transition-transform ${recentsOpen ? 'rotate-90' : ''}`}
                >
                  ▶
                </span>
                {t('On this device ({n})', { n: recents.length })}
              </button>
            </h2>
            {confirmingClearAll ? (
              <div className="flex items-center gap-2 text-xs">
                <span className="text-slate-500 dark:text-slate-400">
                  {t('Delete all {n}? This can’t be undone.', { n: recents.length })}
                </span>
                <button
                  onClick={() => void handleDeleteAll()}
                  className="font-semibold text-red-600 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300"
                >
                  {t('Yes, delete')}
                </button>
                <button
                  onClick={() => setConfirmingClearAll(false)}
                  className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                >
                  {t('Cancel')}
                </button>
              </div>
            ) : (
              <button
                onClick={() => setConfirmingClearAll(true)}
                className="text-xs text-slate-400 hover:text-red-600 dark:hover:text-red-400"
              >
                {t('Delete all')}
              </button>
            )}
          </div>
          <ul id="recents-list" hidden={!recentsOpen} className="space-y-2">
            {recents.map(r => (
              <li key={r.id} className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    {renamingId === r.id ? (
                      <div className="flex items-center gap-2">
                        <input
                          autoFocus
                          value={renameDraft}
                          onChange={e => setRenameDraft(e.target.value)}
                          onKeyDown={e => {
                            if (e.key === 'Enter') void saveRename(r)
                            else if (e.key === 'Escape') cancelRename()
                          }}
                          className="min-w-0 flex-1 rounded-md border border-slate-300 px-2 py-1 text-sm focus:border-orange-500 focus:outline-none focus:ring-1 focus:ring-orange-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                        <button onClick={() => saveRename(r)} className="shrink-0 text-xs font-semibold text-orange-700 hover:text-orange-800 dark:text-orange-400 dark:hover:text-orange-300">{t('Save')}</button>
                        <button onClick={cancelRename} className="shrink-0 text-xs text-slate-400 hover:text-slate-600 dark:hover:text-slate-200">{t('Cancel')}</button>
                      </div>
                    ) : (
                      <div className="font-medium text-slate-800 truncate dark:text-slate-100">{r.name}</div>
                    )}
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {fmtTime(r.durationSec)} · {sourceLabels(r, tr)}{r.hasVideo ? ` · ${t('video')}` : ''}
                    </div>
                  </div>
                  {renamingId !== r.id && (
                    <div className="shrink-0 flex items-center gap-2 text-xs">
                      <button
                        onClick={() => handleOpen(r)}
                        disabled={busy}
                        className="text-slate-400 hover:text-orange-700 disabled:opacity-50 dark:hover:text-orange-400"
                        aria-label={t('Open {name}', { name: r.name })}
                      >
                        {t('Open')}
                      </button>
                      <button
                        onClick={() => startRename(r)}
                        className="text-slate-400 hover:text-orange-700 dark:hover:text-orange-400"
                        aria-label={t('Rename {name}', { name: r.name })}
                      >
                        {t('Rename')}
                      </button>
                      <button
                        onClick={() => void handleDelete(r)}
                        className="text-slate-400 hover:text-red-600 dark:hover:text-red-400"
                        aria-label={t('Delete {name}', { name: r.name })}
                      >
                        {t('Delete')}
                      </button>
                    </div>
                  )}
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  {r.hasVideo ? (
                    <button
                      onClick={() => handleDownloadNative(r)}
                      className="u-btn u-btn--sm"
                    >
                      {t('{type} video', { type: nativeExt(r).toUpperCase() })}
                    </button>
                  ) : (
                    AUDIO_FORMATS.map(f => (
                      <button
                        key={f}
                        onClick={() => handleDownload(r, f)}
                        disabled={busyFormat !== null}
                        className="u-btn u-btn--sm disabled:cursor-wait"
                      >
                        {busyFormat === `${r.id}:${f}` ? t('Encoding…') : FORMAT_META[f].label}
                      </button>
                    ))
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

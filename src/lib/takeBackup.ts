// A copy of the take being recorded, written to this device every couple of
// seconds, so a crash, a reload or a flat battery doesn't lose it.
//
// The rules are those of the SDK's useUnfinishedWork, which isn't used here
// because it writes the whole of the work every time: an hour of screen
// recording has to be added to, not rewritten.
//
//   * Only the tab a take was made in is offered it. Nobody signs in here, so
//     the next person to open Recorder in this browser may be somebody else
//     (James, 2026-12-23). Another tab's copy goes after a day.
//   * A take still being recorded is never offered (a Web Lock says so).
//   * The copy goes once the finished recording has been saved.
//   * Practice mode writes nothing.
//   * It is a safety net: any storage failure ends the copy, never the take.
import { isPracticing } from '@unisim/sdk'
import type { Source } from './types'

const DB_NAME = 'universal-recorder-unfinished'
const TAKES = 'takes'
const PARTS = 'parts'
const FLUSH_MS = 2000
const KEEP_OTHER_TAB_MS = 24 * 60 * 60 * 1000
const TAB_KEY = 'universal-recorder:tab'

export interface UnfinishedTake {
  id: string
  tab: string
  name: string
  sources: Source[]
  mimeType: string
  hasVideo: boolean
  startedAt: number
  savedAt: number
  durationSec: number
}

interface Part { take: string; n: number; blob: Blob }

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => {
      req.result.createObjectStore(TAKES, { keyPath: 'id' })
      req.result.createObjectStore(PARTS, { keyPath: ['take', 'n'] })
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function run<T>(mode: IDBTransactionMode, work: (tx: IDBTransaction) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await openDb()
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const tx = db.transaction([TAKES, PARTS], mode)
      const req = work(tx)
      tx.oncomplete = () => resolve(req ? req.result : undefined)
      tx.onerror = tx.onabort = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}

const partsOf = (id: string) => IDBKeyRange.bound([id, 0], [id, Infinity])

function removeTake(id: string): Promise<unknown> {
  return run('readwrite', tx => {
    tx.objectStore(TAKES).delete(id)
    tx.objectStore(PARTS).delete(partsOf(id))
  })
}

let tab: string | undefined
/** This tab's own id: it outlives a reload or a restored tab, not a closed one. */
function tabId(): string {
  if (tab) return tab
  try {
    tab = sessionStorage.getItem(TAB_KEY) ?? crypto.randomUUID()
    sessionStorage.setItem(TAB_KEY, tab)
  } catch { tab ??= String(Math.random()) }
  return tab
}

const lockName = (id: string) => `${DB_NAME}:${id}`

/** Is a page still recording this one? A page being reloaded lets go a moment after the new one starts. */
async function inUse(id: string): Promise<boolean> {
  if (!navigator.locks) return false
  const wait = new AbortController()
  const timer = setTimeout(() => wait.abort(), 500)
  try {
    await navigator.locks.request(lockName(id), { signal: wait.signal }, () => {})
    return false
  } catch {
    return true
  } finally {
    clearTimeout(timer)
  }
}

/** The copy of one take. `add` is given every chunk; `end` throws the copy away. */
export class TakeBackup {
  private take: UnfinishedTake | null
  private waiting: Blob[] = []
  private n = 0
  private queue: Promise<unknown> = Promise.resolve()
  private timer = 0
  private letGo: () => void = () => {}

  constructor(about: { name: string; sources: Source[] }) {
    const now = Date.now()
    this.take = isPracticing() ? null : {
      id: crypto.randomUUID(), tab: tabId(), ...about, mimeType: '', hasVideo: false, startedAt: now, savedAt: now, durationSec: 0,
    }
    if (!this.take) return
    void navigator.locks?.request(lockName(this.take.id), () => new Promise<void>(done => { this.letGo = done })).catch(() => {})
    document.addEventListener('visibilitychange', this.flush)
  }

  add = (chunk: Blob, now: { mimeType: string; hasVideo: boolean; durationSec: number }): void => {
    if (!this.take) return
    Object.assign(this.take, now)
    this.waiting.push(chunk)
    if (!this.timer) this.timer = window.setTimeout(this.flush, this.n ? FLUSH_MS : 0)
  }

  private flush = (): void => {
    window.clearTimeout(this.timer)
    this.timer = 0
    if (!this.take || !this.waiting.length) return
    const take = { ...this.take, savedAt: Date.now() }
    const part: Part = { take: take.id, n: this.n++, blob: new Blob(this.waiting) }
    this.waiting = []
    this.queue = this.queue.then(async () => {
      if (!this.take) return
      try {
        await run('readwrite', tx => {
          tx.objectStore(PARTS).put(part)
          tx.objectStore(TAKES).put(take)
        })
      } catch {
        // Most likely full. A copy with a hole in it is no use, and the
        // finished recording will want the room.
        this.close()
        await removeTake(take.id).catch(() => {})
      }
    })
  }

  /** The recording is saved, or thrown away: so is the copy. */
  async end(): Promise<void> {
    const id = this.take?.id
    this.close()
    await this.queue
    if (id) await removeTake(id).catch(() => {})
  }

  private close(): void {
    this.take = null
    this.waiting = []
    window.clearTimeout(this.timer)
    document.removeEventListener('visibilitychange', this.flush)
    this.letGo()
  }
}

/** The takes this tab was cut off in the middle of, newest first. Clears out other tabs' old ones. */
export async function findUnfinished(): Promise<UnfinishedTake[]> {
  if (isPracticing()) return []
  try {
    const all = (await run<UnfinishedTake[]>('readonly', tx => tx.objectStore(TAKES).getAll())) ?? []
    const mine: UnfinishedTake[] = []
    for (const take of all) {
      const ours = take.tab === tabId()
      if (!ours && Date.now() - take.savedAt < KEEP_OTHER_TAB_MS) continue
      if (await inUse(take.id)) continue
      // Under a second is a false start, not a recording.
      if (ours && take.durationSec >= 1) mine.push(take)
      else await removeTake(take.id)
    }
    return mine.sort((a, b) => b.savedAt - a.savedAt)
  } catch {
    return []
  }
}

/** The recording as far as it got, or null if the copy has gone. */
export async function readUnfinished(take: UnfinishedTake): Promise<Blob | null> {
  const parts = await run<Part[]>('readonly', tx => tx.objectStore(PARTS).getAll(partsOf(take.id)))
  return parts?.length ? new Blob(parts.map(p => p.blob), { type: take.mimeType }) : null
}

export async function discardUnfinished(take: UnfinishedTake): Promise<void> {
  await removeTake(take.id).catch(() => {})
}

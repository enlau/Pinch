import { BodyLimitError } from '@/shared/lib/body-limit-error'
export interface ResponseView {
  mediaType: string
  textual: boolean
  status: number
  statusText: string
  headers: [string, string][]
  bytes: number
  preview: string
  complete: boolean
  failure: string | null
}
interface Entry {
  tabId: string
  chunks: Uint8Array<ArrayBuffer>[]
  view: ResponseView
  decoder: TextDecoder
  listening: boolean
  blob: Blob | null
  lastPublished: number
}
export function createResponseRepository(
  budget = 32 * 1024 * 1024,
  onEvict: (runId: string) => void = () => {},
) {
  const entries = new Map<string, Entry>()
  const listeners = new Set<() => void>()
  const touched = new Map<string, number>()
  const objectUrls = new Map<string, { runId: string; timer: ReturnType<typeof setTimeout> }>()
  let clock = 0
  const revoke = (url: string) => {
    const owned = objectUrls.get(url)
    if (!owned) return
    clearTimeout(owned.timer)
    URL.revokeObjectURL(url)
    objectUrls.delete(url)
  }
  let total = 0
  const notify = () => {
    for (const listener of listeners) listener()
  }
  const remove = (id: string) => {
    const entry = entries.get(id)
    if (entry) total -= entry.view.bytes
    entries.delete(id)
    touched.delete(id)
    onEvict(id)
    for (const [url, owner] of objectUrls) if (owner.runId === id) revoke(url)
  }
  const trim = (additional: number, current: string) => {
    for (const [id, entry] of [...entries].sort(
      ([a], [b]) => (touched.get(a) ?? 0) - (touched.get(b) ?? 0),
    )) {
      if (total + additional <= budget) break
      if (id !== current && !entry.listening) remove(id)
    }
    if (total + additional > budget)
      throw new BodyLimitError('Response memory budget reached (32 MiB).')
  }
  function blob(id: string): Blob | null {
    const entry = entries.get(id)
    if (!entry) return null
    touched.set(id, ++clock)
    return (entry.blob ??= new Blob(entry.chunks, {
      type: entry.view.mediaType || 'application/octet-stream',
    }))
  }
  return {
    touch(id: string) {
      if (entries.has(id)) touched.set(id, ++clock)
    },
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    get: (id: string | null) => (id ? (entries.get(id)?.view ?? null) : null),
    begin(id: string, tabId: string, response: Response) {
      if (entries.size >= 100) {
        for (const [oldId, entry] of entries)
          if (!entry.listening) {
            remove(oldId)
            break
          }
      }
      const mediaType = response.headers.get('content-type') ?? ''
      const textual =
        !mediaType ||
        /^(text\/|application\/(json|xml|javascript|x-www-form-urlencoded))|\+(json|xml)(;|$)/i.test(
          mediaType,
        )
      touched.set(id, ++clock)
      entries.set(id, {
        tabId,
        chunks: [],
        decoder: new TextDecoder(),
        listening: true,
        lastPublished: 0,
        blob: null,
        view: {
          mediaType,
          textual,
          status: response.status,
          statusText: response.statusText,
          headers: [...response.headers],
          bytes: 0,
          preview: '',
          complete: false,
          failure: null,
        },
      })
      notify()
    },
    append(id: string, bytes: Uint8Array<ArrayBuffer>) {
      const entry = entries.get(id)
      if (!entry) return
      trim(bytes.byteLength, id)
      entry.chunks.push(bytes)
      total += bytes.byteLength
      entry.blob = null
      const remaining = 65_536 - entry.view.preview.length
      const preview =
        entry.view.textual && remaining > 0
          ? (
              entry.view.preview +
              entry.decoder.decode(bytes.subarray(0, remaining * 4), { stream: true })
            ).slice(0, 65_536)
          : entry.view.preview
      entry.view = { ...entry.view, bytes: entry.view.bytes + bytes.byteLength, preview }
      if (performance.now() - entry.lastPublished >= 80) {
        entry.lastPublished = performance.now()
        notify()
      }
    },
    finish(id: string, failure: string | null = null) {
      const entry = entries.get(id)
      if (!entry) return
      entry.listening = false
      entry.view = {
        ...entry.view,
        preview: (entry.view.preview + entry.decoder.decode()).slice(0, 65_536),
        complete: !failure,
        failure,
      }
      notify()
    },
    download: blob,
    createDownloadUrl(id: string): string | null {
      const body = blob(id)
      if (!body) return null
      const url = URL.createObjectURL(body)
      objectUrls.set(url, { runId: id, timer: setTimeout(() => revoke(url), 1000) })
      return url
    },
    deleteTab(tabId: string) {
      for (const [id, entry] of entries) if (entry.tabId === tabId) remove(id)
      notify()
    },
    clear() {
      for (const id of [...entries.keys()]) remove(id)
      total = 0
      notify()
    },
    bytes: () => total,
    counts: () => ({
      entries: entries.size,
      bytes: total,
      objectUrls: objectUrls.size,
      subscribers: listeners.size,
    }),
  }
}
export type ResponseRepository = ReturnType<typeof createResponseRepository>

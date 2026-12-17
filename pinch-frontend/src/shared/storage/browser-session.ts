export interface DraftSession {
  key: string
  restoreKey: string
  enabled: boolean
  setEnabled(enabled: boolean): void
  release(): void
}
export type OpenDraftSession = () => Promise<DraftSession>
const preferenceKey = 'pinch:workspace-session:v2'
const previousPreferenceKey = 'pinch:draft-session:v1'
const legacyPreferenceKey = 'requestcraft:draft-session:v1'

// sessionStorage can be copied by window.open. An exclusive lock forks such copies before any writes.
export const openBrowserDraftSession: OpenDraftSession = async () => {
  let key = crypto.randomUUID() as string
  let enabled = true
  const current = sessionStorage.getItem(preferenceKey)
  const previous = current === null ? sessionStorage.getItem(previousPreferenceKey) : null
  const legacy =
    current === null && previous === null ? sessionStorage.getItem(legacyPreferenceKey) : null
  const raw = current ?? previous ?? legacy
  if (raw) {
    const value: unknown = JSON.parse(raw)
    if (
      typeof value !== 'object' ||
      value === null ||
      !('key' in value) ||
      typeof value.key !== 'string' ||
      !/^[\w-]{1,128}$/.test(value.key) ||
      !('enabled' in value) ||
      typeof value.enabled !== 'boolean'
    )
      throw new Error('Invalid session preference')
    key = value.key
    enabled = current !== null ? value.enabled : true
  }
  const restoreKey = key
  if (!navigator.locks) throw new Error('Isolated draft persistence requires Web Locks')
  const acquire = (id: string) =>
    new Promise<(() => void) | null>((resolve, reject) => {
      void navigator.locks
        .request(`pinch-drafts:${id}`, { ifAvailable: true }, async (lock) => {
          if (!lock) {
            resolve(null)
            return
          }
          await new Promise<void>((release) => {
            resolve(release)
          })
        })
        .catch(reject)
    })
  let release = await acquire(key)
  if (!release) {
    key = crypto.randomUUID()
    release = await acquire(key)
  }
  if (!release) throw new Error('Could not isolate this workspace')
  try {
    sessionStorage.setItem(preferenceKey, JSON.stringify({ key, enabled }))
    if (previous !== null) sessionStorage.removeItem(previousPreferenceKey)
    if (legacy !== null) sessionStorage.removeItem(legacyPreferenceKey)
  } catch (error) {
    release()
    throw error
  }
  return {
    key,
    restoreKey,
    enabled,
    setEnabled(next) {
      sessionStorage.setItem(preferenceKey, JSON.stringify({ key, enabled: next }))
      enabled = next
    },
    release,
  }
}

import type { FetchImplementation, Transport } from './contracts'
import { classifyTransportFailure } from './errors'

// Raw transport is deliberately independent of backend authentication and tabs.
export function createFetchTransport(
  fetcher: FetchImplementation = globalThis.fetch.bind(globalThis),
): Transport {
  return async (url, init) => {
    try {
      return { ok: true, value: await fetcher(url, init) }
    } catch {
      return { ok: false, error: classifyTransportFailure(init.signal) }
    }
  }
}

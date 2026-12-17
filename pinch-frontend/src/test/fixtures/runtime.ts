import {
  createWorkspaceRuntime,
  type RuntimeOptions,
} from '@/features/workspace/application/workspace-runtime'
import { parseConfig } from '@/shared/config/env'
import type { Transport } from '@/shared/api/contracts'
export function testRuntime(options: RuntimeOptions = {}) {
  const recovery = new Map<string, string>()
  const config = parseConfig('http://127.0.0/api/v1/')
  if (!config.ok) throw new Error(config.error)
  const transport: Transport = async () => ({
    ok: false,
    error: { kind: 'network', message: 'Fixture only' },
  })
  return createWorkspaceRuntime(config.value, transport, {
    ...options,
    recoveryJournal: options.recoveryJournal ?? {
      read: (key) => recovery.get(key),
      write: (key, snapshot) => {
        recovery.set(key, snapshot)
      },
      remove: (key) => {
        recovery.delete(key)
      },
    },
  })
}
export function activeTab(runtime: ReturnType<typeof testRuntime>) {
  const id = runtime.workspaceStore.getState().activeTabId
  const store = id ? runtime.tabStores.get(id) : undefined
  if (!store) throw new Error('Missing active tab')
  return store
}

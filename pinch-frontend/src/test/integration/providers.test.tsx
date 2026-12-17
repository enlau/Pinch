import { renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { ReactNode } from 'react'
import { parseConfig } from '@/shared/config/env'
import { WorkspaceProvider } from '@/features/workspace/ui/WorkspaceProvider'
import { useWorkspaceRuntime } from '@/features/workspace/ui/workspace-context'
import { useRequestTab } from '@/features/tabs/ui/tab-context'
import { TabStoreProvider } from '@/features/tabs/ui/TabStoreProvider'
import { createTabStore } from '@/features/tabs/model/create-tab-store'

const configuration = parseConfig('http://127.0.0/api/v1/')
if (!configuration.ok) throw new Error(configuration.error)
const config = configuration.value

describe('scoped provider hooks', () => {
  it('keeps the workspace runtime stable across provider rerenders', async () => {
    const wrapper = ({ children }: { children: ReactNode }) => (
      <WorkspaceProvider config={config}>{children}</WorkspaceProvider>
    )
    const { result, rerender } = renderHook(useWorkspaceRuntime, { wrapper })
    await waitFor(() => expect(result.current).not.toBeNull())
    const initial = result.current
    rerender()
    expect(result.current).toBe(initial)
  })
  it('creates independent runtimes for independent mounts', async () => {
    const wrapper = ({ children }: { children: ReactNode }) => (
      <WorkspaceProvider config={config}>{children}</WorkspaceProvider>
    )
    const first = renderHook(useWorkspaceRuntime, { wrapper })
    const second = renderHook(useWorkspaceRuntime, { wrapper })
    await waitFor(() => expect(first.result.current).not.toBeNull())
    await waitFor(() => expect(second.result.current).not.toBeNull())
    expect(first.result.current.tabStores).not.toBe(second.result.current.tabStores)
    first.result.current.auth.setToken('test-token')
    expect(second.result.current.auth.getToken()).toBeNull()
  })
  it('fails clearly outside the workspace provider', () => {
    expect(() => renderHook(useWorkspaceRuntime)).toThrow('within WorkspaceProvider')
  })
  it('binds request hooks to the provided tab store', () => {
    const store = createTabStore('tab-a')
    store.getState().setUrl('/fixture')
    const wrapper = ({ children }: { children: ReactNode }) => (
      <TabStoreProvider store={store}>{children}</TabStoreProvider>
    )
    const { result } = renderHook(() => useRequestTab((state) => state.draft.url), { wrapper })
    expect(result.current).toBe('/fixture')
  })
  it('fails clearly outside a request tab provider', () => {
    expect(() => renderHook(() => useRequestTab((state) => state.draft.url))).toThrow(
      'within TabStoreProvider',
    )
  })
})

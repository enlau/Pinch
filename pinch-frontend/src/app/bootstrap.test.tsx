import { act, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mountApplication } from './bootstrap'
import { installAuthenticatedApi } from '@/test/fixtures/auth'

afterEach(() => {
  sessionStorage.removeItem('pinch:auth-token:v1')
  vi.restoreAllMocks()
})

describe('application initialization', () => {
  it('rejects a missing root with an actionable error', () => {
    expect(() => mountApplication(null)).toThrow('requires a #root element')
  })
  it('mounts the actual app entry boundary and unmounts cleanly', async () => {
    installAuthenticatedApi()
    window.history.replaceState(null, '', '/#/workspace')
    const container = document.createElement('div')
    document.body.append(container)
    let root: ReturnType<typeof mountApplication> | undefined
    await act(() => {
      root = mountApplication(container)
    })
    expect(await screen.findByRole('heading', { name: 'Untitled Request' })).toBeInTheDocument()
    await act(() => {
      root?.unmount()
    })
    expect(container).toBeEmptyDOMElement()
    container.remove()
  })
})

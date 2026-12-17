import { StrictMode } from 'react'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '@/app/App'
import { installAuthenticatedApi } from '@/test/fixtures/auth'

beforeEach(() => {
  window.history.replaceState(null, '', '/#/workspace')
  installAuthenticatedApi()
})
afterEach(() => {
  sessionStorage.removeItem('pinch:auth-token:v1')
  vi.restoreAllMocks()
})

describe('application routes and shell', () => {
  it('mounts the initialized shell in StrictMode after validating the session', async () => {
    const fetcher = vi.spyOn(globalThis, 'fetch')
    render(
      <StrictMode>
        <App />
      </StrictMode>,
    )
    expect(await screen.findByRole('heading', { name: 'Untitled Request' })).toBeInTheDocument()
    expect(screen.getByRole('complementary', { name: 'Workspace sidebar' })).toBeInTheDocument()
    expect(screen.getByRole('tablist', { name: 'Open requests' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled()
    expect(fetcher).toHaveBeenCalled()
  })
  it('preserves scoped drafts and environment selection across page navigation', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.type(await screen.findByRole('textbox', { name: 'Request URL' }), '/users')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Active environment' }), '')
    const navigation = within(screen.getByRole('navigation', { name: 'Main navigation' }))
    await user.click(navigation.getByRole('link', { name: 'Environments' }))
    expect(screen.getByRole('heading', { name: 'Environments', level: 1 })).toBeInTheDocument()
    await user.click(navigation.getByRole('link', { name: 'Workspace' }))
    expect(screen.getByRole('textbox', { name: 'Request URL' })).toHaveValue('/users')
    expect(screen.getByRole('combobox', { name: 'Active environment' })).toHaveValue('')
  })
  it('keeps request URL fields isolated between navigable tabs', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.type(await screen.findByRole('textbox', { name: 'Request URL' }), '/first')
    await user.click(screen.getByRole('button', { name: 'New request' }))
    expect(screen.getByRole('textbox', { name: 'Request URL' })).toHaveValue('')
    const firstTab = within(screen.getByRole('tablist', { name: 'Open requests' })).getAllByRole(
      'tab',
    )[0]
    if (!firstTab) throw new Error('Missing first tab')
    await user.click(firstTab)
    expect(screen.getByRole('textbox', { name: 'Request URL' })).toHaveValue('/first')
  })
  it('supports an empty workspace after closing the last clean request', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'Close Untitled Request' }))
    expect(
      screen.getByRole('heading', { name: 'Make room for your next idea.' }),
    ).toBeInTheDocument()
  })
  it('renders deep-linked environment and unknown routes with recovery', async () => {
    window.history.replaceState(null, '', '/#/missing')
    const user = userEvent.setup()
    render(<App />)
    expect(
      await screen.findByRole('heading', { name: 'This path leads nowhere.' }),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Back to workspace' }))
    expect(screen.getByRole('heading', { name: 'Untitled Request' })).toBeInTheDocument()
  })
  it('shows actionable invalid-configuration errors without bootstrapping a workspace', () => {
    render(<App configuration={{ ok: false, error: 'Set VITE_API_BASE_URL.' }} />)
    expect(screen.getByRole('alert')).toHaveTextContent('Set VITE_API_BASE_URL.')
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument()
  })
})

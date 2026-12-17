import { Profiler } from 'react'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import { createTabStore } from '@/features/tabs/model/create-tab-store'
import { RequestTab } from '@/features/tabs/ui/RequestTab'
it('typing and configuring A never rerenders B’s label; A only tracks its visible projection', () => {
  const a = createTabStore('a'),
    b = createTabStore('b')
  const aCommits = vi.fn(),
    bCommits = vi.fn(),
    action = vi.fn()
  const props = {
    canMoveLeft: true,
    canMoveRight: true,
    canDuplicate: true,
    onSelect: action,
    onClose: action,
    onDuplicate: action,
    onMove: action,
    onRename: action,
  }
  render(
    <>
      <Profiler id="a" onRender={aCommits}>
        <RequestTab store={a} selected {...props} />
      </Profiler>
      <Profiler id="b" onRender={bCommits}>
        <RequestTab store={b} selected={false} {...props} />
      </Profiler>
    </>,
  )
  const baseline = bCommits.mock.calls.length
  act(() => a.getState().setUrl('/u'))
  const aAfterDirty = aCommits.mock.calls.length
  act(() => {
    a.getState().setUrl('/users')
    a.getState().addRow('headers')
    a.getState().setBodyKind('json')
  })
  expect(bCommits).toHaveBeenCalledTimes(baseline)
  expect(aCommits).toHaveBeenCalledTimes(aAfterDirty)
  act(() => a.getState().setMethod('POST'))
  expect(aCommits.mock.calls.length).toBeGreaterThan(aAfterDirty)
  expect(bCommits).toHaveBeenCalledTimes(baseline)
})

it('renames the active tab inline on Enter or blur and cancels with Escape', async () => {
  const store = createTabStore('a')
  const user = userEvent.setup()
  render(
    <RequestTab
      store={store}
      selected
      canMoveLeft={false}
      canMoveRight={false}
      canDuplicate
      onSelect={vi.fn()}
      onClose={vi.fn()}
      onDuplicate={vi.fn()}
      onMove={vi.fn()}
      onRename={(id, name) => store.getState().updateTabName(id, name)}
    />,
  )
  await user.dblClick(screen.getByText('Untitled Request'))
  const input = screen.getByRole('textbox', { name: 'Rename request tab' })
  await user.clear(input)
  await user.type(input, 'Team endpoint{Enter}')
  expect(store.getState().name).toBe('Team endpoint')
  expect(screen.queryByRole('textbox', { name: 'Rename request tab' })).not.toBeInTheDocument()
  await user.dblClick(screen.getByText('Team endpoint'))
  await user.clear(screen.getByRole('textbox', { name: 'Rename request tab' }))
  await user.type(screen.getByRole('textbox', { name: 'Rename request tab' }), 'Discard{Escape}')
  expect(store.getState().name).toBe('Team endpoint')
  await user.dblClick(screen.getByText('Team endpoint'))
  await user.clear(screen.getByRole('textbox', { name: 'Rename request tab' }))
  await user.type(screen.getByRole('textbox', { name: 'Rename request tab' }), 'Saved on blur')
  await user.tab()
  expect(store.getState().name).toBe('Saved on blur')
})

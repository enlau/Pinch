import { previewRequestUrl } from '@/features/requests/compiler/compile-request'
import { useCallback, useEffect, useState } from 'react'
import { useStore } from 'zustand'
import { Plus } from 'lucide-react'
import { SplitPane } from '@/components/layout/SplitPane'
import { Button } from '@/components/ui/Button'
import { TabStoreProvider } from '@/features/tabs/ui/TabStoreProvider'
import { useRequestTab } from '@/features/tabs/ui/tab-context'
import { RequestTab } from '@/features/tabs/ui/RequestTab'
import { selectDirty } from '@/features/tabs/model/tab-selectors'
import { TabStrip } from '@/features/tabs/ui/TabStrip'
import { RequestEditor } from '@/features/requests/ui/RequestEditor'
import { ResponsePanel } from '@/features/responses/ui/ResponsePanel'
import { limits } from '@/shared/config/limits'
import { useWorkspaceRuntime } from './workspace-context'
import { WorkspaceToolbar } from './WorkspaceToolbar'
import { DraftPersistenceControl, WorkspaceNotice } from './DraftPersistenceControl'
function ActiveRequest() {
  const runtime = useWorkspaceRuntime()
  const id = useRequestTab((s) => s.id)
  const title = useRequestTab((s) => s.name)
  const draft = useRequestTab((s) => s.draft)
  const view = useRequestTab((s) => s.view)
  const dirty = useRequestTab(selectDirty)
  const execution = useRequestTab((s) => s.execution)
  const diagnostics = useRequestTab((s) => s.diagnostics)
  const history = useRequestTab((s) => s.history)
  const liveTiming = useRequestTab((s) => s.liveTiming)
  const previousRef = useRequestTab((s) => s.lastResponseRef)
  const catalog = useStore(runtime.environmentStore)
  const [preview, setPreview] = useState('')
  useEffect(() => {
    const timer = setTimeout(
      () => setPreview(previewRequestUrl(draft, catalog, runtime.config.apiBaseUrl)),
      150,
    )
    return () => clearTimeout(timer)
  }, [draft, catalog, runtime.config.apiBaseUrl])
  const ratio = useStore(runtime.workspaceStore, (s) => s.layout.splitRatio)
  const setRatio = useStore(runtime.workspaceStore, (s) => s.setSplitRatio)
  const actions = runtime.tabStores.get(id)?.getState()
  if (!actions) return null
  return (
    <div
      className="active-request"
      role="tabpanel"
      id={`panel-${id}`}
      aria-labelledby={`tab-${id}`}
    >
      <WorkspaceToolbar />
      <SplitPane
        ratio={ratio}
        onRatio={setRatio}
        scrollTop={view.scrollTop}
        onScroll={actions.setScrollTop}
        request={
          <RequestEditor
            busy={['queued', 'sending', 'receiving'].includes(execution.phase)}
            previewUrl={preview}
            diagnostics={diagnostics}
            onSend={() => runtime.send(id)}
            onStop={() => runtime.executions.cancel(id)}
            title={title}
            draft={draft}
            dirty={dirty}
            section={view.section}
            onTitle={(name) => runtime.updateTabName(id, name)}
            onSection={actions.setSection}
            onMethodChange={(method) => {
              actions.setMethod(method)
              runtime.updateSuggestedTabName(id)
            }}
            onUrlChange={(url) => {
              actions.setUrl(url)
              runtime.updateSuggestedTabName(id)
            }}
            onAddRow={actions.addRow}
            onPatchRow={actions.patchRow}
            onRemoveRow={actions.removeRow}
            onBodyKind={actions.setBodyKind}
            onBody={actions.setBodyDraft}
            onTimeout={actions.setTimeoutMs}
            onCredentials={actions.setCredentials}
            registerFile={runtime.files.add}
          />
        }
        response={
          <ResponsePanel
            repository={runtime.responses}
            execution={execution}
            history={history}
            liveTiming={liveTiming}
            previousRef={previousRef}
            inspector={runtime.inspector}
          />
        }
      />
    </div>
  )
}
export function WorkspacePage() {
  const runtime = useWorkspaceRuntime()
  const tabIds = useStore(runtime.workspaceStore, (s) => s.tabIds)
  const activeId = useStore(runtime.workspaceStore, (s) => s.activeTabId)
  const activate = useStore(runtime.workspaceStore, (s) => s.activateTab)
  const activeStore = activeId ? runtime.tabStores.get(activeId) : undefined
  const focusTab = (id: string | null) =>
    requestAnimationFrame(() =>
      document.getElementById(id ? `tab-${id}` : 'empty-new-request')?.focus(),
    )
  const close = useCallback(
    (id: string) => {
      const tab = runtime.tabStores.get(id)?.getState()
      if (!tab || (selectDirty(tab) && !window.confirm('Discard this modified request?'))) return
      runtime.closeTab(id)
      focusTab(runtime.workspaceStore.getState().activeTabId)
    },
    [runtime],
  )
  const duplicate = useCallback(
    (id: string) => {
      focusTab(runtime.duplicateTab(id))
    },
    [runtime],
  )
  const move = useCallback(
    (id: string, direction: -1 | 1) => {
      runtime.moveTab(id, direction)
      focusTab(id)
    },
    [runtime],
  )
  return (
    <div className="workspace-page">
      <div className="workspace-session-bar">
        <span>
          {tabIds.length} open request{tabIds.length === 1 ? '' : 's'}{' '}
          <span className="text-muted">· Drag tabs to reorder</span>
        </span>
        <DraftPersistenceControl />
      </div>
      <WorkspaceNotice />
      <TabStrip
        onCreate={() => focusTab(runtime.createTab())}
        canCreate={tabIds.length < limits.openTabs}
        onReorder={runtime.reorderTab}
        onMove={move}
        onClose={close}
      >
        {tabIds.map((id, index) => {
          const store = runtime.tabStores.get(id)
          return store ? (
            <RequestTab
              key={id}
              store={store}
              selected={activeId === id}
              onSelect={activate}
              onClose={close}
              onDuplicate={duplicate}
              onMove={move}
              onRename={runtime.updateTabName}
              canMoveLeft={index > 0}
              canMoveRight={index < tabIds.length - 1}
              canDuplicate={tabIds.length < limits.openTabs}
            />
          ) : null
        })}
      </TabStrip>
      {activeStore ? (
        <TabStoreProvider key={activeId} store={activeStore}>
          <ActiveRequest />
        </TabStoreProvider>
      ) : (
        <div className="empty-workspace">
          <span className="eyebrow">A CLEAN SLATE</span>
          <h1>Make room for your next idea.</h1>
          <p>Open a request to start building.</p>
          <Button id="empty-new-request" onClick={() => focusTab(runtime.createTab())}>
            <Plus size={16} />
            New request
          </Button>
        </div>
      )}
    </div>
  )
}

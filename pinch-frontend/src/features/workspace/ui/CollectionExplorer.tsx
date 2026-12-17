import { useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useStore } from 'zustand'
import { ChevronDown, ChevronRight, FileText, Folder, Plus } from 'lucide-react'
import { createRequestDraft } from '@/features/requests/model/request'
import type { CollectionFolder, CollectionRequest } from '../model/collection-store'
import { useWorkspaceRuntime } from './workspace-context'

type CreationKind = 'folder' | 'request'

function InlineNameInput({
  label,
  initialValue = '',
  onCommit,
  onCancel,
}: {
  label: string
  initialValue?: string
  onCommit(name: string): void
  onCancel(): void
}) {
  const [name, setName] = useState(initialValue)
  const finished = useRef(false)
  const commit = () => {
    if (finished.current) return
    finished.current = true
    if (name.trim()) onCommit(name.trim())
    else onCancel()
  }
  return (
    <input
      autoFocus
      className="collection-name-input"
      aria-label={label}
      value={name}
      maxLength={120}
      placeholder={label}
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => setName(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault()
          event.currentTarget.blur()
        }
        if (event.key === 'Escape') {
          finished.current = true
          onCancel()
        }
      }}
    />
  )
}

function RequestNode({
  id,
  depth,
  onOpen,
}: {
  id: string
  depth: number
  onOpen(id: string): void
}) {
  const { collectionStore } = useWorkspaceRuntime()
  const node = useStore(collectionStore, (state) => state.nodes[id])
  const [editing, setEditing] = useState(false)
  if (node?.kind !== 'request') return null
  const request: CollectionRequest = node
  if (editing)
    return (
      <div className="collection-inline-editor" style={{ paddingLeft: 14 + depth * 14 }}>
        <InlineNameInput
          label={`Rename ${request.name}`}
          initialValue={request.name}
          onCommit={(name) => {
            collectionStore.getState().renameNode(id, name)
            setEditing(false)
          }}
          onCancel={() => setEditing(false)}
        />
      </div>
    )
  return (
    <button
      className="collection-tree-row collection-request-row"
      style={{ paddingLeft: 14 + depth * 14 }}
      onClick={() => onOpen(id)}
      onDoubleClick={() => setEditing(true)}
      onContextMenu={(event) => {
        event.preventDefault()
        setEditing(true)
      }}
      title={request.name}
    >
      <FileText size={14} />
      <span>{request.name}</span>
      <small>{request.draft.method}</small>
    </button>
  )
}

function FolderNode({
  id,
  depth,
  onOpen,
}: {
  id: string
  depth: number
  onOpen(id: string): void
}) {
  const runtime = useWorkspaceRuntime()
  const folder = useStore(runtime.collectionStore, (state) => state.nodes[id])
  const [showActions, setShowActions] = useState(false)
  const [creating, setCreating] = useState<CreationKind | null>(null)
  if (folder?.kind !== 'folder') return null
  const current: CollectionFolder = folder
  const startCreating = (kind: CreationKind) => {
    setShowActions(false)
    setCreating(kind)
  }
  const createChild = (name: string) => {
    if (creating === 'folder') {
      runtime.collectionStore.getState().createFolder(id, name)
    } else {
      const activeId = runtime.workspaceStore.getState().activeTabId
      const active = activeId ? runtime.tabStores.get(activeId)?.getState() : undefined
      const draft =
        active?.draft ?? createRequestDraft(runtime.environmentStore.getState().defaultId)
      runtime.collectionStore.getState().addRequest(id, name, draft)
    }
    setCreating(null)
  }
  const activeId = runtime.workspaceStore.getState().activeTabId
  const suggestedRequestName = activeId
    ? (runtime.tabStores.get(activeId)?.getState().name ?? 'New Request')
    : 'New Request'
  return (
    <div role="group" aria-label={current.name}>
      <div className="collection-folder-line" style={{ paddingLeft: 8 + depth * 14 }}>
        <button
          className="collection-tree-row collection-folder-row"
          aria-expanded={current.expanded}
          onClick={() => runtime.collectionStore.getState().toggleFolder(id)}
        >
          {current.expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          <Folder size={14} />
          <span>{current.name}</span>
          <small>{current.childIds.length}</small>
        </button>
        <button
          className="collection-branch-add"
          aria-label={`Add inside ${current.name}`}
          aria-expanded={showActions}
          onClick={() => setShowActions((open) => !open)}
        >
          <Plus size={14} />
        </button>
      </div>
      {showActions && (
        <div className="collection-create-menu" style={{ paddingLeft: 25 + depth * 14 }}>
          <button onClick={() => startCreating('folder')}>New Folder</button>
          <button onClick={() => startCreating('request')}>New Request</button>
        </div>
      )}
      {creating && (
        <div className="collection-inline-editor" style={{ paddingLeft: 25 + depth * 14 }}>
          <InlineNameInput
            key={creating}
            label={creating === 'folder' ? 'New folder name' : 'New request name'}
            initialValue={creating === 'request' ? suggestedRequestName : ''}
            onCommit={createChild}
            onCancel={() => setCreating(null)}
          />
        </div>
      )}
      {current.expanded && (
        <div>
          {current.childIds.map((childId) => {
            const child = runtime.collectionStore.getState().nodes[childId]
            return child?.kind === 'folder' ? (
              <FolderNode key={childId} id={childId} depth={depth + 1} onOpen={onOpen} />
            ) : (
              <RequestNode key={childId} id={childId} depth={depth + 1} onOpen={onOpen} />
            )
          })}
        </div>
      )}
    </div>
  )
}

export function CollectionExplorer() {
  const runtime = useWorkspaceRuntime()
  const navigate = useNavigate()
  const location = useLocation()
  const rootIds = useStore(runtime.collectionStore, (state) => state.rootIds)
  const [creatingRoot, setCreatingRoot] = useState(false)
  const [notice, setNotice] = useState('')
  const open = (id: string) => {
    const tabId = runtime.openCollectionRequest(id)
    if (!tabId) {
      setNotice('Close a request tab before opening another.')
      return
    }
    setNotice('')
    if (location.pathname !== '/workspace') void navigate('/workspace')
  }
  return (
    <div
      className="sidebar-explorer"
      role="tabpanel"
      id="sidebar-pane-collections"
      aria-labelledby="sidebar-tab-collections"
    >
      <div className="sidebar-section-title collection-header">
        <span>COLLECTIONS</span>
        <button disabled={creatingRoot} onClick={() => setCreatingRoot(true)}>
          + New Collection
        </button>
      </div>
      <div className="collection-explorer-body">
        {creatingRoot && (
          <div className="collection-inline-editor collection-root-editor">
            <InlineNameInput
              label="New collection name"
              onCommit={(name) => {
                runtime.collectionStore.getState().createFolder(null, name)
                setCreatingRoot(false)
              }}
              onCancel={() => setCreatingRoot(false)}
            />
          </div>
        )}
        {rootIds.length === 0 && !creatingRoot && (
          <p className="sidebar-empty-note">Create a collection to organize requests.</p>
        )}
        {rootIds.map((id) => (
          <FolderNode key={id} id={id} depth={0} onOpen={open} />
        ))}
        {notice && (
          <p role="status" className="sidebar-empty-note">
            {notice}
          </p>
        )}
      </div>
    </div>
  )
}

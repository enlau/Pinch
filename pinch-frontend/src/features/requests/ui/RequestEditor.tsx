import type { Diagnostic } from '@/shared/lib/diagnostics'
import { ArrowRight } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import {
  requestMethods,
  type BodyDraft,
  type BodyKind,
  type EditorSection,
  type RequestDraft,
  type RequestMethod,
  type RowGroup,
  type TextRowPatch,
} from '../model/request'
import { RowEditor } from './RowEditor'
import { BodyEditor } from './bodies/BodyEditor'
export interface RequestEditorProps {
  busy: boolean
  previewUrl: string
  diagnostics: readonly Diagnostic[]
  onSend(): void
  onStop(): void
  title: string
  draft: RequestDraft
  dirty: boolean
  section: EditorSection
  onTitle(title: string): void
  onSection(section: EditorSection): void
  onMethodChange(method: RequestMethod): void
  onUrlChange(url: string): void
  onAddRow(group: RowGroup): void
  onPatchRow(group: RowGroup, id: string, patch: TextRowPatch): void
  onRemoveRow(group: RowGroup, id: string): void
  onBodyKind(kind: BodyKind): void
  onBody(body: BodyDraft): void
  onTimeout(value: number): void
  onCredentials(value: RequestDraft['credentials']): void
  registerFile(file: File): string
}
const sections: { id: EditorSection; label: string }[] = [
  { id: 'query', label: 'Parameters' },
  { id: 'headers', label: 'Headers' },
  { id: 'body', label: 'Body' },
  { id: 'overrides', label: 'Variables' },
  { id: 'settings', label: 'Settings' },
]
export function RequestEditor(props: RequestEditorProps) {
  const { title, draft, dirty, section } = props
  return (
    <div className="request-editor">
      <div className="request-heading">
        <div>
          <span className="eyebrow">REQUEST</span>
          <h1>{title || 'Untitled Request'}</h1>
        </div>
        <span className="badge">{dirty ? 'Modified' : 'New draft'}</span>
      </div>
      <div className="url-bar">
        <label className="method-select">
          <span className="sr-only">HTTP method</span>
          <select
            value={draft.method}
            onChange={(e) => {
              const method = requestMethods.find((m) => m === e.target.value)
              if (method) props.onMethodChange(method)
            }}
          >
            {requestMethods.map((method) => (
              <option key={method}>{method}</option>
            ))}
          </select>
        </label>
        <label className="url-input">
          <span className="sr-only">Request URL</span>
          <input
            value={draft.url}
            onChange={(e) => props.onUrlChange(e.target.value)}
            placeholder="{{base_url}}/your-endpoint"
            spellCheck={false}
            autoComplete="off"
          />
        </label>
        <Button
          variant="primary"
          onClick={props.busy ? props.onStop : props.onSend}
          aria-describedby="send-availability"
        >
          {props.busy ? 'Stop' : 'Send'}
          <ArrowRight size={15} />
        </Button>
      </div>
      <p className="input-help" id="send-availability">
        {props.previewUrl ? `Resolved URL: ${props.previewUrl}` : 'Enter a URL to send a request.'}
      </p>
      {props.diagnostics.length > 0 && (
        <ul className="compile-errors" role="alert">
          {props.diagnostics.map((diagnostic, i) => (
            <li key={i}>
              <strong>{diagnostic.field}</strong>: {diagnostic.message}
              {diagnostic.start !== undefined ? ` (offset ${diagnostic.start})` : ''}
            </li>
          ))}
        </ul>
      )}
      <div className="editor-sections" role="group" aria-label="Request configuration">
        {sections.map((item) => (
          <button
            key={item.id}
            aria-pressed={section === item.id}
            className={section === item.id ? 'is-active' : ''}
            onClick={() => props.onSection(item.id)}
          >
            {item.label}
            {(item.id === 'headers' || item.id === 'query') && (
              <span className="count">{draft[item.id].length}</span>
            )}
          </button>
        ))}
      </div>
      {(section === 'query' || section === 'headers' || section === 'overrides') && (
        <RowEditor
          label={section === 'query' ? 'Parameter' : section === 'headers' ? 'Header' : 'Variable'}
          rows={draft[section]}
          onAdd={() => props.onAddRow(section)}
          onPatch={(id, patch) => props.onPatchRow(section, id, patch)}
          onRemove={(id) => props.onRemoveRow(section, id)}
        />
      )}
      {section === 'body' && (
        <BodyEditor
          kind={draft.activeBodyKind}
          drafts={draft.bodyDrafts}
          onKind={props.onBodyKind}
          onChange={props.onBody}
          registerFile={props.registerFile}
        />
      )}
      {section === 'settings' && (
        <div className="request-settings">
          <p className="input-help">
            Redirects are blocked for requests with bodies, cookies, custom headers, or secret URL
            values. The browser removes Authorization when following a redirect to another origin.
          </p>
          <label className="field-label">
            Request name
            <input
              aria-label="Request name"
              value={title}
              maxLength={120}
              onChange={(e) => props.onTitle(e.target.value)}
            />
          </label>
          <label className="field-label">
            Timeout (milliseconds)
            <input
              aria-label="Request timeout"
              type="number"
              min={1}
              max={120000}
              value={draft.timeoutMs}
              onChange={(e) => props.onTimeout(e.target.valueAsNumber)}
            />
          </label>
          <label className="field-label">
            Cookies
            <select
              aria-label="Request cookies"
              value={draft.credentials}
              onChange={(e) =>
                props.onCredentials(e.target.value === 'include' ? 'include' : 'omit')
              }
            >
              <option value="omit">Do not send cookies</option>
              <option value="include">Include cookies (requires server support)</option>
            </select>
          </label>
        </div>
      )}
    </div>
  )
}

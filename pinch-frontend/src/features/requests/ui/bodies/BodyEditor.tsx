import { Button } from '@/components/ui/Button'
import {
  createTextRow,
  type BodyDraft,
  type BodyDrafts,
  type BodyKind,
  type MultipartRow,
} from '../../model/request'
import { RowEditor } from '../RowEditor'
const kinds: { value: BodyKind; label: string }[] = [
  { value: 'none', label: 'None' },
  { value: 'json', label: 'JSON' },
  { value: 'text', label: 'Raw text' },
  { value: 'urlencoded', label: 'URL encoded' },
  { value: 'multipart', label: 'Multipart form' },
  { value: 'binary', label: 'Binary file' },
]
export function BodyEditor({
  kind,
  drafts,
  onKind,
  onChange,
  registerFile,
}: {
  kind: BodyKind
  drafts: BodyDrafts
  onKind(kind: BodyKind): void
  onChange(body: BodyDraft): void
  registerFile(file: File): string
}) {
  const body = drafts[kind]
  const changeMultipart = (rows: MultipartRow[]) => onChange({ kind: 'multipart', rows })
  return (
    <div className="body-editor">
      <label className="body-kind">
        Body type
        <select
          aria-label="Body type"
          value={kind}
          onChange={(e) => {
            const value = kinds.find((k) => k.value === e.target.value)?.value
            if (value) onKind(value)
          }}
        >
          {kinds.map((k) => (
            <option key={k.value} value={k.value}>
              {k.label}
            </option>
          ))}
        </select>
      </label>
      {body.kind === 'none' && <p className="empty-rows">This request has no body.</p>}
      {(body.kind === 'json' || body.kind === 'text') && (
        <>
          {body.kind === 'text' && (
            <label className="field-label">
              Media type
              <input
                aria-label="Text media type"
                value={body.mediaType}
                onChange={(e) => onChange({ ...body, mediaType: e.target.value })}
              />
            </label>
          )}
          <textarea
            aria-label={body.kind === 'json' ? 'JSON body' : 'Text body'}
            className="body-text"
            spellCheck={false}
            value={body.text}
            onChange={(e) => onChange({ ...body, text: e.target.value })}
            placeholder={body.kind === 'json' ? '{\n  "name": "{{name}}"\n}' : 'Request body'}
          />
        </>
      )}
      {body.kind === 'urlencoded' && (
        <RowEditor
          label="Form field"
          rows={body.rows}
          onAdd={() => onChange({ ...body, rows: [...body.rows, createTextRow()] })}
          onPatch={(id, patch) =>
            onChange({
              ...body,
              rows: body.rows.map((r) => (r.id === id ? { ...r, ...patch } : r)),
            })
          }
          onRemove={(id) => onChange({ ...body, rows: body.rows.filter((r) => r.id !== id) })}
        />
      )}
      {body.kind === 'binary' && (
        <>
          <label className="field-label">
            Binary file
            <input
              key={body.fileRef ?? 'empty'}
              aria-label="Choose binary file"
              type="file"
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file)
                  onChange({
                    ...body,
                    fileRef: registerFile(file),
                    filename: file.name,
                    mediaType: file.type || 'application/octet-stream',
                  })
              }}
            />
          </label>
          {body.filename && (
            <p className="file-caption">
              {body.filename}
              {!body.fileRef && ' — select this file again to send it.'}
            </p>
          )}
          <label className="field-label">
            Media type
            <input
              aria-label="Binary media type"
              value={body.mediaType}
              onChange={(e) => onChange({ ...body, mediaType: e.target.value })}
            />
          </label>
          {body.filename && (
            <Button
              variant="ghost"
              onClick={() => onChange({ ...body, fileRef: null, filename: '' })}
            >
              Remove file
            </Button>
          )}
        </>
      )}
      {body.kind === 'multipart' && (
        <div className="multipart-editor">
          {body.rows.map((row, index) => (
            <div className="multipart-row" key={row.id}>
              <input
                type="checkbox"
                aria-label={`Enable multipart ${index + 1}`}
                checked={row.enabled}
                onChange={(e) =>
                  changeMultipart(
                    body.rows.map((r) =>
                      r.id === row.id ? { ...r, enabled: e.target.checked } : r,
                    ),
                  )
                }
              />
              <input
                aria-label={`Multipart name ${index + 1}`}
                value={row.name}
                placeholder="Name"
                onChange={(e) =>
                  changeMultipart(
                    body.rows.map((r) => (r.id === row.id ? { ...r, name: e.target.value } : r)),
                  )
                }
              />
              {row.kind === 'text' ? (
                <>
                  <input
                    aria-label={`Multipart value ${index + 1}`}
                    value={row.value}
                    type={row.secret ? 'password' : 'text'}
                    onChange={(e) =>
                      changeMultipart(
                        body.rows.map((r) =>
                          r.id === row.id ? { ...row, value: e.target.value } : r,
                        ),
                      )
                    }
                  />
                  <label className="secret-toggle">
                    <input
                      type="checkbox"
                      aria-label={`Keep multipart ${index + 1} secret`}
                      checked={row.secret}
                      onChange={(e) =>
                        changeMultipart(
                          body.rows.map((r) =>
                            r.id === row.id ? { ...row, secret: e.target.checked } : r,
                          ),
                        )
                      }
                    />
                    Secret
                  </label>
                </>
              ) : (
                <label className="multipart-file">
                  <input
                    aria-label={`Choose multipart file ${index + 1}`}
                    type="file"
                    onChange={(e) => {
                      const file = e.target.files?.[0]
                      if (file)
                        changeMultipart(
                          body.rows.map((r) =>
                            r.id === row.id
                              ? { ...row, fileRef: registerFile(file), filename: file.name }
                              : r,
                          ),
                        )
                    }}
                  />
                  <span>
                    {row.filename}
                    {row.filename && !row.fileRef && ' — select again'}
                  </span>
                </label>
              )}
              <Button
                variant="ghost"
                aria-label={`Remove multipart ${index + 1}`}
                onClick={() => changeMultipart(body.rows.filter((r) => r.id !== row.id))}
              >
                Remove
              </Button>
            </div>
          ))}
          <div className="body-actions">
            <Button
              onClick={() => changeMultipart([...body.rows, { ...createTextRow(), kind: 'text' }])}
            >
              Add text field
            </Button>
            <Button
              onClick={() =>
                changeMultipart([
                  ...body.rows,
                  {
                    id: crypto.randomUUID(),
                    kind: 'file',
                    enabled: true,
                    name: '',
                    filename: '',
                    fileRef: null,
                  },
                ])
              }
            >
              Add file field
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}

import type { Diagnostic } from '@/shared/lib/diagnostics'
import type { EnvironmentCatalog } from '../model/environment-store'
import type { Variable } from '../model/types'

export const variableName = /^[A-Za-z_][A-Za-z0-9_.-]*$/
const expression = /^\{\{[ \t]*([A-Za-z_][A-Za-z0-9_.-]*)[ \t]*\}\}$/
const maxText = 1_048_576
export interface Scope {
  values: ReadonlyMap<string, Variable>
  diagnostics: Diagnostic[]
}
export function captureScope(
  overrides: readonly Variable[],
  environmentId: string | null,
  catalog: EnvironmentCatalog,
): Scope {
  const values = new Map<string, Variable>()
  const diagnostics: Diagnostic[] = []
  const environment = catalog.environments.find((e) => e.id === environmentId)
  if (environmentId !== null && !environment)
    diagnostics.push({
      field: 'environment',
      code: 'missing-environment',
      message: 'Select an existing environment.',
    })
  function add(rows: readonly Variable[], field: string) {
    const seen = new Set<string>()
    for (const [index, row] of rows.entries()) {
      if (row.enabled === false || (!row.name && !row.value)) continue
      const path = `${field}[${row.id ?? index}]`
      if (!variableName.test(row.name))
        diagnostics.push({
          field: path,
          code: 'invalid-name',
          message: 'Use a valid variable name.',
        })
      else if (seen.has(row.name))
        diagnostics.push({
          field: path,
          code: 'duplicate-variable',
          message: 'Enabled variable names must be unique within each scope.',
        })
      else values.set(row.name, { ...row })
      seen.add(row.name)
    }
  }
  add(catalog.globals, 'globals')
  add(environment?.variables ?? [], 'environment.variables')
  add(overrides, 'overrides')
  return { values, diagnostics }
}
export function substitute(
  source: string,
  scope: Scope,
  field: string,
  diagnostics: Diagnostic[],
  redact = false,
): string {
  if (source.length > maxText) {
    diagnostics.push({ field, code: 'text-limit', message: 'A text field exceeds 1 MiB.' })
    return ''
  }
  const parts: string[] = []
  let cursor = 0,
    open = -1,
    nested = false,
    length = 0
  const add = (part: string) => {
    length += part.length
    if (length <= maxText) parts.push(part)
  }
  const error = (code: string, message: string, start: number, end: number) =>
    diagnostics.push({ field, code, message, start, end })
  // Delimiters are visited once; substituted values are terminal and are never rescanned.
  for (const match of source.matchAll(/\{\{|\}\}/g)) {
    const at = match.index
    if (match[0] === '{{') {
      if (open >= 0) {
        nested = true
        error('nested-token', 'Nested tokens are not supported.', at, at + 2)
      } else {
        open = at
        nested = false
      }
    } else if (open < 0)
      error('unexpected-close', 'Closing token has no opening delimiter.', at, at + 2)
    else {
      const token = source.slice(open, at + 2)
      const name = expression.exec(token)?.[1]
      add(source.slice(cursor, open))
      if (!nested && name) {
        const variable = scope.values.get(name)
        if (!variable)
          error('unresolved-token', 'Variable is not defined in the active scopes.', open, at + 2)
        add(variable ? (redact && variable.secret ? '[REDACTED]' : variable.value) : token)
      } else {
        error('invalid-token', 'Use {{variable_name}} with a valid name.', open, at + 2)
        add(token)
      }
      cursor = at + 2
      open = -1
    }
  }
  if (open >= 0)
    error('unclosed-token', 'Token is missing its closing delimiter.', open, source.length)
  add(source.slice(cursor))
  if (length > maxText) {
    diagnostics.push({ field, code: 'expansion-limit', message: 'Resolved text exceeds 1 MiB.' })
    return ''
  }
  return parts.join('')
}

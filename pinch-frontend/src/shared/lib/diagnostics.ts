export interface Diagnostic {
  field: string
  code: string
  message: string
  start?: number
  end?: number
}

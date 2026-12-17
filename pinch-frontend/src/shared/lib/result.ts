export type Result<T, E> = { ok: true; value: T } | { ok: false; error: E }

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

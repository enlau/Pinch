export const formatMs = (value: number | null | undefined) =>
  value == null ? 'Unavailable' : `${value.toFixed(3)} ms`

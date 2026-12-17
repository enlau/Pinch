import { TREE_ROW_HEIGHT } from './json-protocol'
export const MAX_TREE_RAIL = 8_000_000
export function virtualWindow(total: number, viewport: number, scrollTop: number) {
  const height = Math.min(MAX_TREE_RAIL, total * TREE_ROW_HEIGHT)
  const scaled = total * TREE_ROW_HEIGHT > MAX_TREE_RAIL
  const visible = Math.max(1, Math.floor(viewport / TREE_ROW_HEIGHT))
  const maxIndex = Math.max(0, total - visible)
  const maxScroll = Math.max(0, height - viewport)
  const first = scaled
    ? Math.min(maxIndex, Math.floor((scrollTop / Math.max(1, maxScroll)) * maxIndex))
    : Math.floor(scrollTop / TREE_ROW_HEIGHT)
  return {
    height,
    scaled,
    first,
    visible,
    scrollTo: (index: number) =>
      scaled
        ? (Math.min(maxIndex, Math.max(0, index)) / Math.max(1, maxIndex)) * maxScroll
        : Math.max(0, index * TREE_ROW_HEIGHT),
  }
}

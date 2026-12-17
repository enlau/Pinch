import type { RequestMethod } from '@/features/requests/model/request'

export function suggestedTabName(method: RequestMethod, resolvedUrl: string): string {
  const url = new URL(resolvedUrl)
  const segments = url.pathname.split('/').filter(Boolean)
  const path = segments.slice(-2).map((segment) => {
    try {
      return decodeURIComponent(segment)
    } catch {
      return segment
    }
  })
  return `${method} - ${path.join('/') || url.hostname}`.slice(0, 120)
}

export function completedTabName(method: RequestMethod, inputUrl: string, baseUrl: string): string {
  const url = new URL(inputUrl, baseUrl)
  const segments = url.pathname.split('/').filter(Boolean)
  const lastSegment = segments.at(-1)
  let label = url.hostname
  if (lastSegment) {
    try {
      label = decodeURIComponent(lastSegment)
    } catch {
      label = lastSegment
    }
  }
  return `${method} - ${label}`.slice(0, 120)
}

import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react'
export function SplitPane({
  request,
  response,
  ratio,
  onRatio,
  scrollTop,
  onScroll,
}: {
  request: ReactNode
  response: ReactNode
  ratio: number
  onRatio(ratio: number): void
  scrollTop: number
  onScroll(top: number): void
}) {
  const container = useRef<HTMLDivElement>(null)
  const requestPane = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    if (requestPane.current) requestPane.current.scrollTop = scrollTop
  }, [scrollTop])
  return (
    <div
      ref={container}
      className="split-pane"
      style={{ '--request-ratio': `${ratio * 100}%` } as CSSProperties}
    >
      <section
        ref={requestPane}
        aria-label="Request editor"
        onScroll={(event) => onScroll(event.currentTarget.scrollTop)}
      >
        {request}
      </section>
      <div
        role="separator"
        tabIndex={0}
        aria-label="Resize request and response panels"
        aria-orientation="horizontal"
        aria-valuemin={25}
        aria-valuemax={80}
        aria-valuenow={Math.round(ratio * 100)}
        className="split-handle"
        onPointerDown={(event) => {
          event.preventDefault()
          event.currentTarget.focus()
          event.currentTarget.setPointerCapture(event.pointerId)
        }}
        onPointerMove={(event) => {
          if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
          const rect = container.current?.getBoundingClientRect()
          if (rect?.height) onRatio((event.clientY - rect.top) / rect.height)
        }}
        onPointerUp={(event) => {
          if (event.currentTarget.hasPointerCapture(event.pointerId))
            event.currentTarget.releasePointerCapture(event.pointerId)
        }}
        onKeyDown={(event) => {
          if (['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) {
            event.preventDefault()
            onRatio(
              event.key === 'Home'
                ? 0.25
                : event.key === 'End'
                  ? 0.8
                  : ratio + (event.key === 'ArrowUp' ? -0.025 : 0.025),
            )
          }
        }}
      >
        <span />
      </div>
      <section aria-label="Response viewer">{response}</section>
    </div>
  )
}

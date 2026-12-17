import type { ReactNode } from 'react'

export function Sidebar({ children }: { children: ReactNode }) {
  return (
    <aside className="sidebar" aria-label="Workspace sidebar">
      {children}
    </aside>
  )
}

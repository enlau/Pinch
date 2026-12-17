import type { ReactNode } from 'react'

export function AppShell({
  header,
  sidebar,
  children,
  footer,
}: {
  header: ReactNode
  sidebar: ReactNode
  children: ReactNode
  footer: ReactNode
}) {
  return (
    <div className="app-shell">
      <a
        href="#main-content"
        className="skip-link"
        onClick={(event) => {
          event.preventDefault()
          document.getElementById('main-content')?.focus()
        }}
      >
        Skip to main content
      </a>
      <header className="app-header">{header}</header>
      <div className="app-body">
        {sidebar}
        <main id="main-content" tabIndex={-1} className="main-content">
          {children}
        </main>
      </div>
      <footer className="app-footer">{footer}</footer>
    </div>
  )
}

import { Component, type ReactNode } from 'react'

export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    if (this.state.failed)
      return (
        <main className="error-page" role="alert">
          <span className="eyebrow">PINCH</span>
          <h1>Something interrupted your workspace</h1>
          <p>Reload the application to start a new session. Unsaved drafts will be lost.</p>
          <button className="button" onClick={() => window.location.reload()}>
            Reload application
          </button>
        </main>
      )
    return this.props.children
  }
}

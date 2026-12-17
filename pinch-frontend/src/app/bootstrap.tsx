import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'

export function mountApplication(container: HTMLElement | null) {
  if (!container) throw new Error('Pinch requires a #root element to mount.')
  const root = createRoot(container)
  root.render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
  return root
}

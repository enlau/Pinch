import { Link } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'

export function NotFoundPage() {
  return (
    <div className="empty-workspace">
      <span className="eyebrow">404 · PAGE NOT FOUND</span>
      <h1>This path leads nowhere.</h1>
      <p>Your workspace is still right where you left it.</p>
      <Link className="button" to="/workspace">
        <ArrowLeft size={16} /> Back to workspace
      </Link>
    </div>
  )
}

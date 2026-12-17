import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Globe2, PanelsTopLeft } from 'lucide-react'
import { CollectionExplorer } from './CollectionExplorer'
import { EnvironmentExplorer } from './EnvironmentExplorer'

type SidebarPane = 'collections' | 'environments'

export function SidebarWorkspaceNavigation() {
  const location = useLocation()
  const navigate = useNavigate()
  const [pane, setPane] = useState<SidebarPane>(() =>
    location.pathname === '/environments' ? 'environments' : 'collections',
  )
  const activePane = location.pathname === '/environments' ? 'environments' : pane
  return (
    <>
      <div className="sidebar-nav" role="tablist" aria-label="Sidebar views">
        <button
          id="sidebar-tab-collections"
          role="tab"
          aria-controls="sidebar-pane-collections"
          aria-selected={activePane === 'collections'}
          className={activePane === 'collections' ? 'active' : ''}
          onClick={() => {
            setPane('collections')
            void navigate('/workspace')
          }}
        >
          <PanelsTopLeft size={16} />
          Request builder
        </button>
        <button
          id="sidebar-tab-environments"
          role="tab"
          aria-controls="sidebar-pane-environments"
          aria-selected={activePane === 'environments'}
          className={activePane === 'environments' ? 'active' : ''}
          onClick={() => setPane('environments')}
        >
          <Globe2 size={16} />
          Environments
        </button>
      </div>
      {activePane === 'collections' ? <CollectionExplorer /> : <EnvironmentExplorer />}
    </>
  )
}

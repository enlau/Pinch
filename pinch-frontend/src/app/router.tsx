import { Navigate, Route, Routes } from 'react-router-dom'
import { WorkspacePage } from '@/features/workspace/ui/WorkspacePage'
import { RootLayout } from '@/routes/RootLayout'
import { EnvironmentsRoute } from '@/routes/EnvironmentsRoute'
import { NotFoundPage } from '@/routes/NotFoundPage'

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<RootLayout />}>
        <Route index element={<Navigate replace to="/workspace" />} />
        <Route path="workspace" element={<WorkspacePage />} />
        <Route path="environments" element={<EnvironmentsRoute />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  )
}

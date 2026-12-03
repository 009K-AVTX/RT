import { StrictMode, Suspense, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import './index.css'
import { getToken, loadRuntimeConfig } from './lib/api'
import { applyTheme, getThemePref } from './lib/theme'
import Console from './pages/Console'
import Login from './pages/Login'

// Loaded on demand: the session window carries the terminal and is only needed in popups.
const SessionWindow = lazy(() => import('./pages/SessionWindow'))
const Join = lazy(() => import('./pages/Join'))

function RequireAuth({ children }: { children: React.ReactElement }) {
  const loc = useLocation()
  if (!getToken()) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname)}`} replace />
  return children
}

applyTheme(getThemePref())

// Where the backend is (rt-config.json), then draw the app.
loadRuntimeConfig().then(() => createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <Suspense fallback={null}>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/join" element={<Join />} />
        <Route path="/session/:id" element={<RequireAuth><SessionWindow /></RequireAuth>} />
        <Route path="/*" element={<RequireAuth><Console /></RequireAuth>} />
      </Routes>
      </Suspense>
    </BrowserRouter>
  </StrictMode>,
))

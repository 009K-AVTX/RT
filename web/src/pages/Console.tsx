import { useState } from 'react'
import { Route, Routes } from 'react-router-dom'
import AppShell, { type Dialog } from '../components/AppShell'
import { ToastProvider } from '../components/ui'
import { StoreProvider } from '../lib/store'
import Computers from './Computers'
import History from './History'
import Overview from './Overview'
import Sessions from './Sessions'
import Team from './Team'

export default function Console() {
  const [dialog, setDialog] = useState<Dialog>(null)
  return (
    <ToastProvider>
      <StoreProvider>
        <AppShell dialog={dialog} setDialog={setDialog}>
          <Routes>
            <Route index element={<Overview setDialog={setDialog} />} />
            <Route path="sessions" element={<Sessions setDialog={setDialog} />} />
            <Route path="computers" element={<Computers setDialog={setDialog} />} />
            <Route path="history" element={<History />} />
            <Route path="team" element={<Team />} />
          </Routes>
        </AppShell>
      </StoreProvider>
    </ToastProvider>
  )
}

export function PageHeader({ title, description, children }: { title: string; description?: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 pb-6">
      <div>
        <h1 className="text-[22px] font-semibold tracking-tight text-fg">{title}</h1>
        {description && <p className="mt-1 text-[13px] text-muted">{description}</p>}
      </div>
      {children && <div className="flex items-center gap-2">{children}</div>}
    </div>
  )
}
